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

- **Last Updated** `2027-01-02 22:58 (UTC+8)`
- **Branch / HEAD** `feat/pwa-pu-pocket` at base `53763b1` (`release/campus-pwa`) plus the local PU Pocket changes
- **Working Tree** This branch contains the local PU Pocket changes and this README record; production remains at `e759e44`.
- **Updated By** OpenAI ChatGPT (local) implemented the PU Pocket changes; DeepSeek Harness reviewed, verified and prepared the branch commits.

### Component Status Matrix

| Component | Path | Version / Target | Status | Latest Verified State | Deployment State | Known Gaps |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Android App** | `app/` | `1.3.5` (`versionCode = 58`), `com.fengkao.timetable`, API 26–36 | Active on `main` (native implementations; NishiLang not on `main`) | `:app:testDebugUnitTest` on merged `main` (`2e6c24e`): **BUILD SUCCESSFUL — 497 tests, 0 failures, 0 errors, 1 skipped** (credential-gated live Xuexitong test). Includes `origin/main` 1.3.4/1.3.5 security & bug fixes + Wave 1/2 empty-classroom data/UI + personalization themes/avatar. Push to `main` triggers hosted Android Build CI. | Merged to `main` and pushed to `origin/main`; not deployed to app stores (no release tag or formal release created) | `VERSIONING.md`: next release must bump `versionCode` above `58`. NishiLang lives only on `chore/per-workspace-env`. |
| **iOS App** | `ios/` | `1.3.3` (`56`), Swift 5.9, iOS 17+ (`NishiCore` + `NishiApp` + `NishiWidget`) | Stable / Active | Not re-run in this doc turn (macOS/Swift toolchain required) | Tracked; macOS CI builds unsigned & sideload IPAs | Unsigned IPAs require user signing; see `ios/CURSOR_HANDOFF.md` for area ownership |
| **HarmonyOS App** | `harmony/` | `1.3.2` (`60`), `nishi.harmon.zznu`, ArkTS / ArkUI API 12 | Active on `main` (matches `origin/main` native code) | `TZ=Asia/Shanghai node harmony/scripts/check.mjs`: **513/513 passed** on merged `main` (2026-12-27) | Merged to `main`; `harmony/**` unchanged vs `origin/main` so Harmony CI does not re-trigger on push | Version behind Android (`1.3.2` vs `1.3.5`); unsigned HAP cannot install on regular devices directly |
| **NishiLang (`nishic`)** *(branch `chore/per-workspace-env` only)* | `tools/nishilang/`, `nishi-spec/` | Node.js 22.18+, 6 modules / 36 generated files | **Removed from `main`** (excluded per user request `no nishilang`); retained on `chore/per-workspace-env` | Revert verified: 0 `nishi-spec/`, `tools/nishilang/` or `*/generated/` files tracked on `main`; 0 code references to `NishiRollout` | Present on `origin/chore/per-workspace-env` only; not on `origin/main` | Re-merging NishiLang into `main` later requires re-syncing generated specs with `origin/main` native security/bug fixes first |
| **PWA Frontend & Node Server** | `pwa/`, `tests/pwa/` | v2.0.0 | Production on `e759e44`; PU Pocket overhaul on `feat/pwa-pu-pocket` | Production keeps the Strata exam UI. The feature branch splits PU Pocket into modules and adds activity detail/members/notices/sign records, share-link and Web Share Target handling, and second-classroom credit applications with file uploads. Server and login code are unchanged. | [Production run 53291908183](https://github.com/gulijushi-svg/nishi/actions/runs/53291908183) verified over HTTPS; the feature branch is not deployed | Campus accounts and physical devices were outside the `e759e44` release check; PU Pocket changes await review/CI and real-account checks. |
| **PWA Electricity Cloud Function** | `pwa/deploy/electricity-fc-function.mjs`, `pwa/deploy/build-electricity.mjs` | Tencent SCF Guangzhou, Node.js 24.11, 128 MB | Live and tracked locally | ZIP tests passed (`build:electricity` clean of `ilife798.com`). Live `POST /api/electricity/zones` (`{}`) returned HTTP 200 with 3 campuses (`西校区`, `主分区`, `东校区`) after the `nishi-pwa` restart on 2026-12-27. | Existing `nishi-electricity` SCF function remains in use (not re-uploaded; SCF handler unchanged). Locally rebuilt ZIP only verified by tests. | Uses the default HTTPS Function URL. See section 8 for the proposed migration. |
| **PWA CI** | `.github/workflows/pwa-check.yml` | Node.js 24 | [PWA checks 53291756917](https://github.com/gulijushi-svg/nishi/actions/runs/53291756917) passed for `e759e44` | Checks and production each passed 422/422 tests with zero skipped. [Gitee mirror 53291756900](https://github.com/gulijushi-svg/nishi/actions/runs/53291756900) succeeded. | All 13 public precache entries matched the reviewed build. | No outstanding deployment failure. |
| **Orca Workspace Recipe** | `orca.yaml`, `scripts/orca-vm/` | Local Windows Orca runtime + Android SDK bootstrap | Active | Last commits on `chore/per-workspace-env` (`788d5da`) | Tracked on `chore/per-workspace-env` | Branch not yet merged into `main` |

---

## 2. Project Overview

**Nishi (泥石)** is an unofficial, student-built campus life aggregator for **Zhengzhou Normal University (郑州师范学院, ZZNU)**. It combines academic schedule, grades, exams, empty classroom queries, Chaoxing Xuexitong (学习通) notifications/todos, course notes, campus drinking water (慧生活 798), self-service laundry (企鹅洗衣), dorm electricity (完美校园), PU Pocket (PU 口袋) second-classroom activities, and express parcel tracking / pickup identity codes.

This monorepo houses **four client platforms** (plus a cross-platform protocol DSL, `NishiLang`, currently maintained only on branch `chore/per-workspace-env` and not on `main`):

1. **Android (`app/`)** — Kotlin, Jetpack Compose, Material 3, DataStore, WorkManager, AlarmManager, home widgets. Release APK targets `arm64-v8a` only; Debug includes `arm64-v8a` + `x86_64`. Includes offline `demo`, `qa`, and `pickup` build variants.
2. **iOS (`ios/`)** — Pure SwiftUI + `NishiCore` SwiftPM package + `NishiWidget` WidgetKit extension, generated via XcodeGen (`ios/project.yml`).
3. **HarmonyOS (`harmony/`)** — Native ArkTS / ArkUI project (must be opened in DevEco Studio at `harmony/`, **not** repo root).
4. **Web PWA (`pwa/`)** — Modern Vite + Preact + TypeScript + Lucide + jsQR mobile/desktop responsive PWA with 5 native-matched color palettes, offline Service Worker precaching (`sw.js`), a zero-runtime-dependency Node.js same-origin API + static server (`pwa/server/`), an operations dashboard (`/admin`), and a bundled domestic cloud function for dorm electricity.
5. **NishiLang (`tools/nishilang/` + `nishi-spec/`, branch `chore/per-workspace-env` only)** — Zero-dependency AOT DSL and compiler (`nishic`) that generates models, defensive JSON parsers, request builders, and contract tests for Android (Kotlin), iOS (Swift 5.9), and HarmonyOS (ArkTS API 12) from a single spec. **Not present on `main`:** `main` intentionally keeps native hand-written parsers (including `origin/main` 1.3.4/1.3.5 security hardening) rather than generated code that would otherwise shadow them.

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
│       └── test/                    # JVM unit tests (host + JVM suites)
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
│   ├── scripts/check.mjs            # Host-side test runner (513 tests on main)
│   └── tests/                       # HarmonyOS host tests
│
├── nishi-spec/                      # [chore/per-workspace-env branch only — not on main] NishiLang specs
│   └── classroom | credit | electricity | pickup | pocket | xuexitong
│
├── tools/
│   ├── nishilang/                   # [chore/per-workspace-env branch only] NishiLang transpiler (`bin/nishic.mjs`)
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
| **Drinking Water (慧生活 798)** | `https://i.ilife798.com/api/v1` | Direct HTTPS (`water.properties` optional override; Android `startFromWidget` semantics) | **Server-direct** via `pwa/server/services.mjs` (`/api/water/*`, safe-start in `startDeviceSafe`) | Graphic captcha + SMS login; bind, status precheck, safe start. Pre-checks status, records `lastControlAttempt` on `session.water` (+ persists) before sending, falls back `ptype=91 → 21` ONLY on `{-82, -88, -20}` (never on timeout/network, which returns 502 `启动结果未确认`), enforces a 10s anti-repeat cooldown (429 `retryAfterSec`) and maps `-87` to HTTP 400 (not 401). UI shows `已启动` for 2.5s + 10s cooldown button, then silently refreshes status — NO endless `mm:ss` duration timer because the API cannot observe physical checkout/payment on the machine. |
| **Self-Service Laundry (企鹅洗衣)** | `https://userapi.qiekj.com` | Direct HTTPS + Alipay SDK | **Browser-direct CORS** (`pwa/src/directClients.ts`) | Overseas server IPs are blocked by upstream WAF. Browser calls official API directly from the user's domestic network; token stays in `localStorage` only. Allowed by `pwa/index.html` CSP `connect-src`. `workStatus` 10 (and 1) treated as idle/free; timed SKU tiers (`perPrice` from `extAttr`) use a two-step `确认下单` flow; `/trade/create` returns `orderId`/`tradeNo`, prePay uses `payType: '13'` (Alipay first); session-expiry errors reset local wash login state. |
| **PU Pocket (PU 口袋)** | `https://apis.pocketuni.net/` | Direct HTTPS + scoped official H5 WebView (`*.pocketuni.net`) | **Browser-direct CORS** (`pwa/src/directClients.ts`) | Same overseas-IP WAF reason as laundry. Token stays in `localStorage` only. Allowed by `pwa/index.html` CSP `connect-src`. |
| **Dorm Electricity (完美校园)** | `xqh5.17wanxiao.com` (`jmData` protocol) | Direct HTTPS from device | **Azure Backend → Tencent Cloud SCF (Guangzhou) → 完美校园** | Mobile calls same-origin `/api/electricity/*`. Azure sends authenticated POST (`X-Nishi-Token`) to Tencent Cloud SCF `nishi-electricity`. SCF verifies SHA-256 digest (`NISHI_ELEC_TOKEN_SHA256`) using `timingSafeEqual` before calling upstream. Queries allow manual student ID; `/api/electricity/bind` enforces active `session.teaching` matching the student ID. |
| **Express Pickup (快递取件)** | Taobao/Cainiao, SF, PDD | Native clients unchanged | All three parcel sources, with live barcodes for Cainiao and PDD only | Same-origin requests. Credentials stay on the server. No identity content in browser storage or backups. |

### PWA Storage, Caching & Security Invariants

- **Server sessions**: Encrypted at rest with AES-256-GCM in `pwa/.data/` (`NISHI_SESSION_SECRET` / `.data/master.key`), bound to `HttpOnly; SameSite=Lax; Path=/api` cookie `nishi_sid` (`Secure` on HTTPS or `NISHI_SECURE_COOKIE=1`).
- **Admin dashboard (`/admin`)**: Authenticated via `Authorization: Bearer <token>` or `X-Admin-Token` (`NISHI_ADMIN_TOKEN` / `.data/admin.token`, constant-time check). Provides anonymous usage overview, upstream probes (electricity probe fetches real campus zones), announcements, and multi-turn feedback ticket replies.
- **Rate limiting**: Default `180` API requests/min/IP (`NISHI_RATE_LIMIT`), body cap `256 KB` (`4 KB` on SCF function).
- **Service Worker (`dist/sw.js`)**: Auto-generated at build time by `nishiSwManifestPlugin` in `pwa/vite.config.ts` with version prefix `v5-<timestamp>` and hashed precache list. **Never caches `/api/*` or `/admin`**.
- **Pickup privacy** Keep synced parcels (Taobao, SF, PDD `extras`) and waybill results out of persistent `AppState.parcels`, `localStorage` and exported JSON backups. On load and restore, `localParcels` filters old remote records. `usePickupParcels` preserves `extras` when Taobao is unlinked (SF/PDD-only mode works) and coalesces concurrent extra syncs. Local mark-picked/delete overrides live only in `localStorage` key `nishi.pwa.pickup.overrides.v1` under FNV-1a-hashed bucket keys (`b<hex>`) containing ONLY `{ picked: { KEY: ts }, deleted: { KEY: ts } }` where `KEY` is uppercase tracking number or `CODE:<code>` — never station names, addresses or user IDs; buckets across all connected platforms are merged by max timestamp so linking Taobao later never loses PDD/SF marks. PDD `pendingQr` (`secretKey`/`ticket`) stays server-side only (note `qrContent` URL legitimately embeds `secret_key=` as part of the QR image, never log it); PDD cookies (`cred.cookies`) persist encrypted in `.data/` and survive server restarts (in-flight `pendingQr` does not — after restart poll returns `expired`). The UI discards outstanding reads and visible account codes after logout or account change. An opaque storage marker updates other tabs. The independent SF configuration stays on this device until unlinked. Never log `adminToken` (startup log prints only the `.data/admin.token` path), tokens, cookies or SMS codes.
- **Home service order** The 10 services (`electricity`, `pickup`, `water`, `wash`, `grades`, `exams`, `notices`, `classroom`, `pocket`, `accounts`) live in one flat `.util-board` grid in `HomeView.tsx` (`LiveUtilities`). Mobile collapsed view shows items 1–4; expanded view shows all 10 in a 4-column grid; desktop (`>=960px`) shows the first 9 in a 3×3 matrix. Custom order is stored only under localStorage key `nishi.pwa.homeServiceOrder` (default order removes the key; `normalizeServiceOrder` sanitizes unknown/duplicate ids and appends new services). Desktop 3×3 visibility is `nth-child(n+10) { display: none }` — do not render a separate second DOM tree for top services or FLIP/drag references will break.
- **Hosting** Production uses Azure and Tencent SCF without a personal computer, local tunnel or relay.

---

## 5. Live Production & Deployment Snapshot (PWA)

- **Public PWA URL**: `https://app.nishiapp.app` (Admin: `https://app.nishiapp.app/admin`)
- **Latest confirmed deployment (2027-01-02 19:38 UTC+8)** [Production run 53291908183](https://github.com/gulijushi-svg/nishi/actions/runs/53291908183) deployed `release/campus-pwa` at `e759e44`. The live assets are `assets/main-DuvEdbhb.js` and `assets/main-_64tnOV2.css`. Service worker `v5-myecl5fa` and its 13 precache entries were verified over HTTPS. The prior JavaScript bundle remains available. The deployment created rollback backup `gha-20270102-113803-e759e44`.
- **Previous deployment (2027-01-01 21:35 UTC+8)** [Production run 53145591329](https://github.com/gulijushi-svg/nishi/actions/runs/53145591329) deployed `release/campus-pwa` at `bd80a56`. The live assets are `assets/main-jOkIys5E.js` and `assets/main-BF26V6CW.css`. Service worker `v5-myd1a2s4` and its 13 cached resources were verified over HTTPS. The previous main bundle remains available.
- **Previous deployment (2027-01-01 21:15 UTC+8)** [Production run 53143544041](https://github.com/gulijushi-svg/nishi/actions/runs/53143544041) deployed `release/campus-pwa` at `b0b0b64`. The live assets are `assets/main-B_JQcNgh.js` and `assets/main-C-o6JiA8.css`. Service worker `v5-myd0m72c` and its 12 cached resources were verified over HTTPS. The previous main bundle remains available.
- **Previous deployment (2027-01-01 09:47 UTC+8)** [Run 53071313145](https://github.com/gulijushi-svg/nishi/actions/runs/53071313145) deployed `release/campus-pwa` at `de84fec`. The main assets are `assets/main-DuH0DcfJ.js` and `assets/main-CWJkw2cJ.css`. The live service worker is `v5-mycc1r50`. The deployment kept prior hashed assets available, backed up the running version before switching and verified the session keys and electricity configuration.
- **Previous deployment (2027-01-01 00:20 UTC+8)** [Run 52998267449](https://github.com/gulijushi-svg/nishi/actions/runs/52998267449) deployed `release/campus-pwa` at `6301cd9`. Live assets `assets/main-DuwWHB2T.js` and `assets/main-CWJkw2cJ.css` matched that build. The service worker was `v5-mybrs4pq`.
- **Previous deployment (2026-12-31 19:39 UTC+8)** [Run 52957818451](https://github.com/gulijushi-svg/nishi/actions/runs/52957818451) deployed `0037a75` with `assets/main-C3dl-8eh.js`.
- **Previous live release (2026-12-27)** On 2026-12-27 the pickup SF/PDD parity + water safe-start + campus craft build (`63d5455`, identical to clean-archive `bfafdbc` frontend dist — `index.html` sha256 `bf7903d06ff779ee89d2c146e70f6e96ad4f83a3e46a535938ece293dbf45e8a`, main script `main-DbrxdVHD.js` sha256 `c2354aed174ddd994ed2c1a9c5bb70d4768903498827524e21134dd6ad885f03`, main CSS `main-CWQca_9F.css` sha256 `a55f8686dd55d0da07e155cfc11793544283d242f7cd495e4ca529be7061930e`, `theme-BNVJTgNd.js`, `theme-Ch1Xrf6Y.css`, Service Worker `v5-my5v707e` sha256 `d8dce4e85d9829ee771d1b6e436a43bc6e37259e913207e3da827cd4f32034c3`) was deployed to Azure `/opt/nishi/pwa` from a clean `git archive` build. Backend `server/` (including new `sf.mjs`, `pdd.mjs`, `pddAnti.mjs`, `vendor/pdd/`, plus updated `index.mjs`, `services.mjs`, `sessions.mjs`, `store.mjs`), root `pickup.js` and `data.js` were also deployed, and `systemd` unit `nishi-pwa` was restarted twice (`ActiveEnterTimestamp` `Sun 2026-12-27 08:47:44 UTC` → `13:11:07 UTC` → `Sun 2026-12-27 13:12:14 UTC` for the final log-redaction upload; `systemctl is-active` = `active`, journal clean, no errors, admin token no longer logged). Earlier hashed main/theme bundles (`main-40kh1Cl3.js`, `main-CE4PvINH.js`, etc.) remain in `assets/` so pages opened before the update keep working.
- **Rollback backups** On Azure: pre-parity full snapshot (previous `dist/`, `server/`, `pickup.js`, `data.js`, `package.json`) at `/opt/nishi/pwa-backups/pre-parity-20261227-131107-bfafdbc` (`chmod 700`); pre-reorder snapshot at `/opt/nishi/pwa-backups/pre-reorder-20261227-112435-400a905/`; earlier v7 snapshots at `/opt/nishi/pwa-backups/pre-v7ui-20261227-105116/` and `/opt/nishi/pwa-backups/pre-v7ui-20261227-105457/`; pre-v7 v6.3 snapshot at `/opt/nishi/pwa-backups/pre-pickup-20261227-1720-de2ef71/`.
- **Historical runtime scope (2026-12-27)** Both the frontend `dist/` and the backend (`server/`, `pickup.js`, `data.js`) are now in sync with commit `63d5455` and the service has been restarted onto the new backend. `.data/` (83 encrypted sessions, `master.key`, `admin.token`) and `/etc/nishi-pwa-electricity.env` (`root:root`, `0600`) were preserved untouched (`SESSIONS_BEFORE=83 SESSIONS_AFTER=83`). The Tencent SCF electricity function was **not** re-uploaded: `ElectricityClient` and `deploy/electricity-fc-function.mjs` were unchanged (only the Water section of `services.mjs` changed; `npm run build:electricity` still passed locally and the ZIP contains no `ilife798.com`/Water code).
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

### NishiLang (`tools/nishilang/`, branch `chore/per-workspace-env` ONLY — absent on `main`) — Requires Node.js >= 22.18

```bash
node tools/nishilang/bin/nishic.mjs check           # Parse, type-check, lower IR, verify in memory
node tools/nishilang/bin/nishic.mjs check --frozen  # Assert checked-in generated files are exact & orphan-free
node tools/nishilang/bin/nishic.mjs build           # Regenerate Kotlin, Swift, ArkTS sources & tests
node tools/nishilang/bin/nishic.mjs test            # Run compiler self-tests + generated node:test contracts
node tools/nishilang/bin/report.mjs                 # Print spec LOC & assertion summary
```

### HarmonyOS (`harmony/`)

```bash
TZ=Asia/Shanghai node harmony/scripts/check.mjs     # Host test suite (513 tests on main)
TZ=UTC node harmony/scripts/check.mjs               # Verify timezone stability
# Optional DevEco SDK ArkTS 1.1 strict check:
node tools/nishilang/bin/check-arkts.mjs "<DEVECO_SDK_HOME>"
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

1. **Keep NishiLang off `main` unless explicitly requested**: `main` uses native hand-written parsers. NishiLang (`tools/nishilang/`, `nishi-spec/`, generated files, `NishiRollout`) lives only on branch `chore/per-workspace-env`; its generated specs do not contain `origin/main` 1.3.4/1.3.5 security hardening.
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

1. **Check installed PWA behavior on physical phones.**
   - Browser checks passed for Home, Study and Exams. A physical-device check after screen lock is still optional.
2. **Eliminate Tencent Cloud SCF test-domain SLA caveat (`Medium Priority`)**:
   - Currently Azure calls SCF via the default public HTTPS Function URL (no SLA). When scaling to wider campus adoption, replace the Function URL call in Azure (`pwa/server/services.mjs`) with signed Tencent Cloud SCF `Invoke` API requests using a least-privilege CAM sub-account (`scf:Invoke` on `nishi-electricity` only) — avoiding both the default-domain caveat and any need to purchase/ICP-file a mainland domain.
3. **NishiLang on branch `chore/per-workspace-env` (not on `main`)**:
   - Per user direction (`no nishilang`), NishiLang was reverted out of `main` so `main` runs native hand-written parsers and keeps `origin/main` 1.3.4/1.3.5 security fixes. NishiLang remains on `chore/per-workspace-env`; do not merge its rollout into `main` without explicit user request and re-syncing its specs with native security fixes.
4. **Reconcile branches & platform versions (`Low–Medium Priority`)**:
   - Merge or clean up `chore/per-workspace-env` vs. `main`; align HarmonyOS (`1.3.2 (60)`) with Android/iOS (`1.3.3 (56)`).
5. **PWA Feature Parity (`Backlog`)**:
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

### 2027-01-02 22:58 (UTC+8) — OpenAI ChatGPT (local), reviewed by DeepSeek Harness
- **Branch / Base Commit** `feat/pwa-pu-pocket` @ `53763b1` (base `release/campus-pwa`)
- **Scope** New `pwa/src/pocket/` modules, `pwa/src/views/PocketPage.tsx`, `pwa/src/directClients.ts`, `pwa/src/App.tsx`, `pwa/src/styles/pocket.css`, `pwa/index.html`, `pwa/public/manifest.webmanifest`, `pwa/vite.config.ts`, `pwa/tsconfig.json`, `tests/pwa/pocket-{credit,links,protocol}.test.mjs` and `README.en.md`.
- **Changes**
  - Split the PU Pocket view into focused modules for the hub, activity sheet/panels, link controls, lists, more pages, credit pages/forms and styling; `PocketPage.tsx` drops from 838 to 392 lines.
  - Expanded the browser-direct PU client: validated IDs and pagination; activity detail plus on-demand members, notices and sign records; calendar, todos, messages and tribes; optional panels keep failures distinct from empty lists; a mid-request PU account switch returns 409 and a stale 401 cannot delete a newer session.
  - Added PU share-link extraction for H5, `puapp://`, `xyhui://`, `nishi://`, Nishi hash links and QR/web-share text, plus a manifest Web Share Target handled by a generated service-worker POST handler. App routing now accepts `#pocket` links and `?puActivityId=`, allows an invitation to open without onboarding, and the CSP allows `upload.qiniup.com` and `img.pocketuni.net`.
  - Added second-classroom credit flows: available modules/forms, application history and detail, all seven PU field types with validation and confirmation, and explicit-only file uploads to object storage without sending the PU authorization token there (`credit.ts`, `creditApi.ts`, `CreditPage.tsx`, `CreditForm.tsx`, `credit.css`).
  - Added regression tests for PU credits, link parsing/share target and protocol/API behavior.
- **Verification**
  - `cd pwa && node node_modules/typescript/bin/tsc --noEmit` — PASS.
  - `TZ=Asia/Shanghai node --import ../tests/pwa/local-only.mjs --test ../tests/pwa/pocket-credit.test.mjs ../tests/pwa/pocket-links.test.mjs ../tests/pwa/pocket-protocol.test.mjs` — PASS (14/14).
  - `TZ=Asia/Shanghai node --import ../tests/pwa/local-only.mjs --test ../tests/pwa/*.test.mjs` — 430 pass, 2 fail. `brand.test.mjs` needs the Android brand icon missing from this partial snapshot (`app/src/main/res/drawable-nodpi/ic_app_logo.png`); `electricity.test.mjs` cannot dlopen Rollup's native module because of the current Node runtime's code-signature validation. Neither failure touches PU Pocket code.
  - `git diff --check` — PASS.
  - Not run in this review: `vite build` (same Rollup native-module limitation; ChatGPT built `pwa/dist/` locally at 2027-01-02 20:16), ChatGPT's browser verification scripts and screenshots in `nishi-pu-20270102` (kept outside Git), real PU accounts, live network writes, production deployment.
- **Deployment Status** Committed on `feat/pwa-pu-pocket`; not deployed.
- **Remaining Issues / Next Steps**
  - Review the branch and let PWA checks run before considering a merge.
  - Real PU login, activity writes (join/cancel/sign/evaluate), credit submission and file upload against live APIs, and Safari/iOS share-target behavior remain unverified.
  - Production remains at `e759e44`; deploy only after review.

### 2027-01-02 19:39 (UTC+8) — OpenAI Codex
- **Branch / Base Commit** `release/campus-pwa` @ `e759e44` (clean before this documentation update)
- **Scope** `README.en.md` records the Strata exam schedule, imminent-exam home and profile release.
- **Changes**
  - Published the reviewed tree from the previous entry. The only runtime changes were in `pwa/src/`. Teaching login, retries, server modules, deployment scripts and cloud functions were unchanged.
- **Verification**
  - A clean archive passed `npm ci --offline --no-audit --no-fund`, `npx --offline tsc --noEmit`, `TZ=Asia/Shanghai npm test` (422/422), `npm run build` and `npm run build:electricity`. The assets were identical to the reviewed preview build.
  - [PWA checks 53291756917](https://github.com/gulijushi-svg/nishi/actions/runs/53291756917) and [Production run 53291908183](https://github.com/gulijushi-svg/nishi/actions/runs/53291908183) each passed 422/422 tests. [Gitee mirror 53291756900](https://github.com/gulijushi-svg/nishi/actions/runs/53291756900) succeeded. `git ls-remote` confirmed both release branches at the same code commit. The deployment log confirmed the exact SHA and backup.
  - `node verify-live.cjs` matched the root HTML, all 13 precache entries and the prior main bundle by SHA-256. Service worker logic and file names matched after ignoring the build-specific version. Public status was healthy and the read-only electricity zone check returned three campuses.
  - External Chrome checks used the downloaded assets and simulated campus endpoints. `node upgrade.cjs` passed four upgrade and offline reload scenarios. `node journey.cjs` passed six viewport sizes from 320 to 1366 px. `node connected.cjs` confirmed cache retention after an incomplete response. `node many.cjs` verified nine simultaneous changes at 320 px.
  - Skipped real account sign-ins, live transactions, physical devices, native builds and cloud function uploads.
- **Deployment Status** Deployed `e759e44` to [the production PWA](https://app.nishiapp.app/) and verified at 2027-01-02 19:38 UTC+8.
- **Remaining Issues / Next Steps** No release blockers. Clients with an older service worker can accept the update prompt or close all open PWA windows and reopen the app.

### 2027-01-02 13:49 (UTC+8) — OpenAI Codex
- **Branch / Base Commit** `release/campus-pwa` @ `e1dfd56` (clean before the local UI changes)
- **Scope** `pwa/src/App.tsx`, `strata/{StrataExams.tsx,StrataHome.tsx,examDisplay.ts,exams.css,pages.css}` and `views/{HomeView.tsx,academic/ExamsPage.tsx,academic/examTimeline.ts,profile/ProfileTabView.tsx}` under `pwa/src`, `tests/pwa/strata-ui.test.mjs` and `README.en.md`.
- **Changes**
  - The Strata schedule shows the nearest sitting once, followed by the remaining exams in calendar order. Long seat descriptions wrap below the room. The next change stays visible when the university posts multiple updates. Other notices and past sittings remain available in disclosures.
  - Home promotes a dated exam during its last 60 minutes and while the existing timeline considers it active. A published start without an end is labelled as started. Conflict detection uses published intervals or a known start inside a class. The ordinary course surface returns when the sitting ends.
  - Profile brings service accounts, theme settings and display mode to the top. The full chooser stays on Appearance. Existing Lake layouts, user preferences, service ordering, server code and teaching login behavior are preserved.
  - Added seven UI regression tests. Anchored the free-weekend fixture to a Monday because the sample generator places classes on the current day even on weekends.
- **Verification**
  - In an isolated copy under `pwa/` with Node 24.24.0, `npm ci --offline --no-fund --no-audit`, `npx --offline tsc --noEmit`, `npm run build` and `npm run build:electricity` passed. `TZ=Asia/Shanghai npm test`, `TZ=UTC npm test` and `TZ=America/Los_Angeles npm test` each passed 422/422. `git diff --check` passed.
  - Local Chrome checks with simulated accounts ran `node journey.cjs` at six widths from 320 to 1366 px. `node connected.cjs` verified manual refresh and cache retention on an incomplete response. `node many.cjs` verified nine simultaneous exam changes at 320 px. `node upgrade.cjs` checked service worker upgrades from the previously verified production assets, local data and offline reloads at four widths. `node touch.cjs` passed four touch scenarios.
  - `node check-demo.cjs` verified the separate offline preview with no outbound requests. An ephemeral macOS WKWebView rendered 16 routes at three widths (48/48). The external preview, scripts and images are outside the repository.
  - Skipped real student accounts, live campus requests, native builds, physical devices, remote CI and production deployment.
- **Deployment Status** Local only. No commit, push, mirror or deployment in this change.
- **Remaining Issues / Next Steps** The 60-minute threshold is a UI default. The existing timeline still uses a two-hour expiry for exams with a known start and no published end.

### 2027-01-01 21:35 (UTC+8) — OpenAI Codex
- **Branch / Base Commit** `release/campus-pwa` @ `bd80a56` (clean before this documentation update)
- **Scope** `README.en.md` records the release of `bd80a56`. Strata is the default interface. Explicit Lake choices, color schemes and service order are preserved. Home shows four reorderable services.
- **Changes**
  - Verified the exact reviewed source tree on GitHub, its mirror on Gitee and its production build. The teaching login and retry behavior did not change.
- **Verification**
  - [PWA checks](https://github.com/gulijushi-svg/nishi/actions/runs/53145402922) and [Production run 53145591329](https://github.com/gulijushi-svg/nishi/actions/runs/53145591329) each passed 415/415 tests with Node 24. The [Gitee mirror](https://github.com/gulijushi-svg/nishi/actions/runs/53145402930) completed and `git ls-remote` returned the same release commit.
  - `node verify-live.cjs` (external read-only checker) matched the root HTML and all 13 precache entries by SHA-256. The service worker matched after normalization of its generated version. The previous JavaScript bundle still matched. Public status was healthy and the electricity zone list returned three campuses.
  - Replayed the two live builds in local Chrome with simulated campus responses at widths of 320, 390, 1280 and 1440 px. Upgrade, both offline themes, service ordering and exam priority passed at all four widths.
  - No real student sign-in, live transactions, native builds, physical-device testing or cloud function deployment.
- **Deployment Status** Deployed `bd80a56` to [the production PWA](https://app.nishiapp.app/) and verified at 2027-01-01 21:35 UTC+8.
- **Remaining Issues / Next Steps** None for this rollout.

### 2027-01-01 21:30 (UTC+8) — OpenAI Codex
- **Branch / Base Commit** `release/campus-pwa` @ `d98364c` (clean before the interface changes)
- **Scope** `pwa/src/strata/`, `theme.ts`, `main.tsx`, `admin.tsx`, `App.tsx`, `components/InterfaceSwitch.tsx`, `useHomeToday.ts`, `useServiceReorder.ts`, home and welcome views, profile and appearance views, styles and the `home-services`, `profile-study-ui` and `strata-ui` test files.
- **Changes**
  - Adapted the recovered Strata design to the release branch. Existing color and display-mode preferences carry over. An explicit Lake preference wins over the Strata default. Both interfaces are available offline.
  - Restored standard-width numerals and round completion controls, added depth and spacing, and extended the visual system to the calendar, study, profile, welcome page, services and dialogs.
  - Reuse the current exam timeline, cache status and account-scoped daily data. Show the first four services in saved order on every screen. Expand to rank all ten. Cancel an interrupted drag without committing it and keep the existing movement and drop animations.
  - Kept the release branch server, login behavior, service worker build and deployment workflow. The original experiment's unrelated server and bundling changes are outside this release.
- **Verification**
  - Node 24 isolated snapshot, `npm ci --offline --no-audit --no-fund`, `npx --offline tsc --noEmit`, `npm run build` and `npm run build:electricity` passed. `TZ=Asia/Shanghai npm test`, `TZ=UTC npm test` and `TZ=America/Los_Angeles npm test` each passed 415/415. A prior timing failure in the new pointer cancellation test was fixed by flushing Preact effects on mount with `act`.
  - `node --import ./tests/pwa/local-only.mjs --test` passed 66/66 and 37/37 in the two external suites. The same release acceptance, data integrity, session, import and service worker checks passed again, including the 35-case device layout suite.
  - Local fixtures with `node strata-touch.cjs`, `node strata-upgrade.cjs` and `node strata-long.cjs` verified touch, cancellation, saved ordering, offline upgrades from the production build, both interfaces and long labels across 14 widths. Chrome offline checks covered 90 route and screen combinations. `swiftc WebKitCheck.swift` and the local WKWebView harness passed 48 renders.
  - No physical phones, real campus sign-ins or payments. Native clients and cloud functions were not deployed.
- **Deployment Status** Local only at verification time. The four data fixes are already live on `b0b0b64`.
- **Remaining Issues / Next Steps** Run hosted checks, synchronize Gitee and verify the deployed PWA and its cache.

### 2027-01-01 21:16 (UTC+8) — OpenAI Codex
- **Branch / Base Commit** `release/campus-pwa` @ `b0b0b64` (clean before this documentation update)
- **Scope** `README.en.md` records the release of `b0b0b64`. Concurrent saves, estimated schedules, exam updates and backup import safeguards passed the release suite.
- **Changes**
  - Verified the exact reviewed source tree on GitHub, its mirror on Gitee and its production build. The teaching login and retry behavior did not change.
- **Verification**
  - [PWA checks](https://github.com/gulijushi-svg/nishi/actions/runs/53114479260) and [Production run 53143544041](https://github.com/gulijushi-svg/nishi/actions/runs/53143544041) each passed 401/401 tests with Node 24. The [Gitee mirror](https://github.com/gulijushi-svg/nishi/actions/runs/53114479214) completed and `git ls-remote` returned the same release commit.
  - `node verify-live.cjs` (external read-only checker) matched the root HTML and all 12 precache entries by SHA-256. The service worker matched after normalization of its generated version. The previous JavaScript bundle still matched. Public status was healthy and the electricity zone list returned three campuses.
  - No real student sign-in, live transactions, native builds, physical-device testing or cloud function deployment.
- **Deployment Status** Deployed `b0b0b64` to [the production PWA](https://app.nishiapp.app/) and verified at 2027-01-01 21:15 UTC+8.
- **Remaining Issues / Next Steps** None for this rollout.

### 2027-01-01 16:40 (UTC+8) — OpenAI Codex, review of DeepSeek Harness changes
- **Branch / Base Commit** `release/campus-pwa` @ `ee24557` (dirty with five related local files at review start)
- **Scope** `pwa/stateSync.js`, `src/useStateSync.ts`, `src/App.tsx`, `data.js`, `import.js`, `server/academicState.mjs`, `server/index.mjs`, `src/examSync.ts`, the home and academic views, import sheet, types, styles and five test files in `tests/pwa/`.
- **Changes**
  - Serialize compatible saves with Web Locks, merge unrelated fields and ask before resolving conflicts. Suspend writes across account changes, resets and restores. Keep unreadable caches intact.
  - Apply delayed estimated schedules to the most recent calendar. Recheck the active session on reconnect or return to stale exams, reject owner mismatches, and keep the last good list with its timestamp and change notes.
  - Validate complete imports before replacement and retain existing records for unrelated accounts. The teaching login request and retry behavior are unchanged.
- **Verification**
  - Node 24, `npm ci --offline --no-audit --no-fund`, `npx --offline tsc --noEmit`, `npm run build` and `npm run build:electricity` passed in an isolated snapshot. `TZ=Asia/Shanghai npm test`, `TZ=UTC npm test` and `TZ=America/Los_Angeles npm test` each passed 401/401.
  - External suites via `node --import ./tests/pwa/local-only.mjs --test` passed 66/66 and 37/37. Local Chrome fixtures via `node` passed `accept.cjs`, `stress.cjs`, `session.cjs`, `resume.cjs`, `imports.cjs` (13 accepted, 25 rejected), `upgrade.cjs`, five previous browser scripts and the 35-case device layout check. All academic writes used synthetic data.
  - Skipped physical devices, live campus logins and transactions, native builds and cloud function deployment.
- **Deployment Status** Local only at verification time. The previous production release is unchanged.
- **Remaining Issues / Next Steps** Check hosted CI and Gitee, deploy the reviewed release and compare live assets. Review the requested default theme separately.

### 2027-01-01 09:49 (UTC+8) — OpenAI Codex
- **Branch / Base Commit** `release/campus-pwa` @ `de84fec` (clean before this documentation-only update)
- **Scope** `README.en.md` sections 1, 5 and 9. Recorded the production rollout of the 15-file reviewed PWA snapshot, including the calendar and backup fixes.
- **Changes**
  - Published the exact reviewed source tree on the release branch and verified the same commit on Gitee. The server login request code and `tests/pwa/teaching-fix.test.mjs` match the previous release. The deployment did not modify electricity backend code or upload a cloud function.
- **Verification**
  - In an isolated checkout with Node 24, `npm ci --offline --no-audit --no-fund`, `npx --offline tsc --noEmit`, `TZ=UTC npm test` (376/376), `npm run build` and `npm run build:electricity` passed from `pwa/`. The separate `node --import ./tests/pwa/local-only.mjs --test <review>/checks/*.test.mjs` run passed 37/37.
  - [Hosted checks](https://github.com/gulijushi-svg/nishi/actions/runs/53071141121) and [production deploy](https://github.com/gulijushi-svg/nishi/actions/runs/53071313145) each passed 376/376 with zero skips. The deployment log confirmed the requested commit, production restart and three campuses in the read-only electricity zone check.
  - Independent HTTPS reads matched the root page and all 12 precached files byte for byte. The service worker matched after normalizing its generated version. `GET /api/status` reported success and the previous main script was still available.
  - A local Chrome test installed the previous build, accepted the update and reopened offline. With synthetic data it preserved the custom calendar and both accounts’ manual records through a same-term refresh. `git diff --check` passed.
  - Not run on physical devices, Safari, native clients or real student accounts.
- **Deployment Status** Deployed `de84fec` to [the production PWA](https://app.nishiapp.app/) on 2027-01-01 at 09:47 UTC+8.
- **Remaining Issues / Next Steps** None for this rollout.

### 2027-01-01 07:46 (UTC+8) — DeepSeek Harness, reviewed by OpenAI Codex
- **Branch / Base Commit** `release/campus-pwa` @ `64ff7ee` (dirty)
- **Scope** `pwa/server/teaching.mjs`, `pwa/data.js`, `pwa/src/App.tsx`, `pwa/src/types.ts`, `tests/pwa/academic-data.test.mjs`, `tests/pwa/storage-recovery.test.mjs` and `README.en.md`.
- **Changes**
  - DeepSeek marked computed schedule metadata as estimated. Refreshing a known term respects its saved calendar. A new term or an explicit calendar uses the returned length, extended to cover retained manual and incoming courses.
  - The hidden account reader checks the raw rows before conversion. Import stops on damage, with a message that omits the account. Startup recovers readable rows and keeps the original cache protected.
  - Codex reviewed and consolidated the regression fixtures. The previous static check referenced the old, lossy normalizer. The updated check verifies the raw reader and compares valid account data with the shared normalizer on both restore and startup. The teaching login transport and `tests/pwa/teaching-fix.test.mjs` are unchanged from the base.
- **Verification**
  - From `pwa/` with Node 24, `node node_modules/typescript/bin/tsc --noEmit`, `npm run build` and `npm run build:electricity` passed. `npm test` passed 376/376 in each of `Asia/Shanghai`, `UTC` and `America/Los_Angeles`. The brand check used the tracked Android logo.
  - From the repository root in each of the same zones, `node --import ./tests/pwa/local-only.mjs --test ../review-kit/*.test.mjs` passed 66/66 and `node --import ./tests/pwa/local-only.mjs --test ../nishi-fixes-reviewed/checks/*.test.mjs` passed 37/37. The original scoped review snapshot passed 15/37 in the local time zone.
  - `node --check pwa/data.js`, `node --check pwa/server/teaching.mjs` and `git diff --check` passed. The first full run flagged the stale normalizer assertion before its replacement with the checks above.
  - With `NISHI_ROOT` set to the built repository, Chrome ran `node <checks>/<probe>.cjs` for `review-browser`, `reconnect-browser`, `switch-browser`, `recovery-browser` and `restore-browser`. Both import surfaces blocked 16 malformed fixtures each. `node ../nishi-pwa-qa/browser/check.cjs` passed all four prior groups including 35 layout cases.
  - Not run on physical devices, Safari, native clients, live accounts, hosted CI or production.
- **Deployment Status** Local only. No commit, push, deployment, service restart or workflow change.
- **Remaining Issues / Next Steps**
  - Local estimates still come from calendar anchors. No official calendar feed was added. Installed-device validation and live portal checks remain outside this review.

### 2027-01-01 07:20 (UTC+8) — OpenAI Codex, review of DeepSeek Harness follow-up
- **Branch / Base Commit** `release/campus-pwa` @ `64ff7ee` (isolated dirty snapshot for review)
- **Scope** The 00:40 change set plus DeepSeek edits in `pwa/server/teaching.mjs`, `pwa/data.js`, `tests/pwa/academic-data.test.mjs`, `tests/pwa/storage-recovery.test.mjs` and the review record in `README.en.md`.
- **Changes**
  - This comparison snapshot adds estimated term dates and lengths to teaching results and protects damaged local vaults and invalid notices on startup. The login request code and its test file match the base.
  - The original working tree was preserved. Review cases and screenshots are kept outside this repository.
- **Verification**
  - From `pwa/`, `npm ci --offline --no-audit --no-fund`, `node node_modules/typescript/bin/tsc --noEmit`, `npm run build`, `npm run build:electricity` passed. `npm test` passed 370/370 per time zone in Asia/Shanghai, UTC and America/Los_Angeles with the tracked Android logo present.
  - From the root, `node --import ./tests/pwa/local-only.mjs --test ../review-kit/*.test.mjs` passed 66/66 in each of the same three time zones. The four earlier Chrome probes passed.
  - The separate review bundle's `review.test.mjs` passed 6/12 on this snapshot. `review-browser.cjs` reproduced both findings with synthetic data. Identical faults were observed in the original 15-file patch.
  - Not run on physical devices, Safari, native apps, live accounts, remote CI or production.
- **Deployment Status** Local review only. No release or infrastructure change.
- **Remaining Issues / Next Steps**
  - Retain the user's first Monday and semester length when syncing estimates for the same term. Still extend the term for later scheduled weeks.
  - Reject broken legacy backup vaults before applying them or preserve the device's intact records for the affected accounts. Repeat both independent probes.

### 2027-01-01 01:00 (UTC+8) — DeepSeek Harness (review follow-up: term metadata & damaged-cache protection)
- **Branch / Base Commit** `release/campus-pwa` @ `64ff7ee` (dirty; deployed code remains `6301cd9`)
- **Scope** `pwa/server/teaching.mjs`, `pwa/data.js`, `tests/pwa/academic-data.test.mjs`, `tests/pwa/storage-recovery.test.mjs`, `README.en.md`, and regenerated QA patch/README.
- **Changes**
  - **Term calendar metadata**: `TeachingClient.queryScheduleTerm` now attaches `termStart` (from the `calendar.js` anchors for the returned `xnm`/`term`) and `weekCount` (`min(30, max(18, highest scheduled week))`). Both `/api/teaching/schedule` and `/api/teaching/login` therefore return the fields the frontend already forwards to `teachingScheduleUpdate`; manual sync and login backfill now apply the same metadata instead of falling back to stale local values. A real-route JSDOM test logs in through `createAppServer`, clicks manual sync, and verifies the saved `termStart`/`weekCount` (including a 23-week course).
  - **Damaged cache detection**: startup now validates raw `academicVault` before `normalizeAcademicVault` can silently drop malformed entries (non-object vault, non-array/missing course or grade arrays, dropped rows, `sample:true`, or non-`manual` sources) and reports non-object top-level `notices` as damage. `protectedCache` therefore stays active and the original localStorage entry remains untouched until explicit confirmation. Added unit cases for every malformed shape and mounted-app tests covering vault-only and notices-only damage.
  - The original 15-file QA snapshot and its counts below describe the earlier, superseded local draft.
- **Verification**
  - Working snapshot `TZ=Asia/Shanghai node --import ../tests/pwa/local-only.mjs --test ../tests/pwa/*.test.mjs`: **373/374 passed**, 1 failed only because this snapshot lacks `app/src/main/res/drawable-nodpi/ic_app_logo.png` (`brand.test.mjs`). Clean base + patch with that Android logo: **374/374** in Asia/Shanghai, UTC and America/Los_Angeles.
  - `node node_modules/typescript/bin/tsc --noEmit`, `node node_modules/vite/bin/vite.js build`, `node deploy/build-electricity.mjs`, `node --check server/teaching.mjs data.js` and `git diff --check` — PASS.
  - Focused suite `academic-data + storage-recovery + teaching-fix + academic-upgrade-regressions`: **55/55 PASS**.
  - Chrome QA scripts (`worker`, `recovery`, `accounts`, `layout`) passed on the updated build in the reviewer rerun, including 35 viewport/route combinations and exam rollover; the new vault/notices damage cases are covered by the JSDOM and pure-state tests above. Not run on physical devices, Safari, native apps, live campus services, or hosted CI.
- **Deployment Status** Local only; no push, deployment, server restart, SCF update or workflow change. Section 5 remains current.
- **Remaining Issues / Next Steps**
  - Test an installed PWA on a phone before wider rollout; older unmarked backups still require manual ownership checks.
  - Term dates remain derived from established `calendar.js` anchors and course weeks, not a live school-calendar feed; an actual non-anchor opening date would still require an explicit calendar configuration.

### 2027-01-01 00:40 (UTC+8) — OpenAI Codex
- **Branch / Base Commit** `release/campus-pwa` @ `64ff7ee` (dirty)
- **Scope** `pwa/data.js`, `pwa/vite.config.ts`, `pwa/src/{App.tsx,api.ts,serviceWorkerUpdate.ts,styles/app.css,views/CourseSheets.tsx,views/WelcomeView.tsx}`, `tests/pwa/{academic-data,academic-upgrade-regressions,service-worker,storage-recovery}.test.mjs` and `README.en.md`.
- **Changes**
  - Leave upgrades waiting until accepted or all clients close. Reload only the accepting window. Remove incomplete precaches on failure.
  - Recover readable records from damaged browser data, keep the original until explicit replacement and show write errors with retry. Preserve manual and demo provenance. Validate backups, check explicit account markers and ask before replacing populated collections. Share one import path across Welcome and Profile.
  - Ignore obsolete teaching responses, retain previous exams on partial results and respect the academic calendar metadata on manual synchronization.
- **Verification**
  - Ran from `pwa/` in an isolated archive of the base with only these changes. `npm ci --offline --no-audit --no-fund`, `node node_modules/typescript/bin/tsc --noEmit`, `npm run build`, `npm run build:electricity` and `git diff --check` passed.
  - `TZ=Asia/Shanghai npm test`, `TZ=UTC npm test` and `TZ=America/Los_Angeles npm test` each passed 366/366, zero skipped. Network access was restricted to loopback.
  - Local Chrome probes with synthetic data passed two-window activation, offline launch after a failed install, cache recovery, cross-account restore rejection, 35 offline viewport/route combinations, resume and minute rollover. Confirmed the original failure modes before patching.
  - Not run on physical devices, Safari, native apps, live campus services, or hosted CI.
- **Deployment Status** Local only. No push, deployment, server or cloud-function change. Section 5 remains current.
- **Remaining Issues / Next Steps**
  - Test an installed PWA on a phone before wider rollout. Older unmarked backups cannot prove ownership. Windows already running older JavaScript retain the old refresh behavior until updated.

### 2027-01-01 00:22 (UTC+8) — OpenAI Codex
- **Branch / Base Commit** `release/campus-pwa` @ `6301cd9` (dirty locally, documentation only in this follow-up)
- **Scope** `README.en.md`, release verification for the Home reminder and upcoming exam order.
- **Changes** Recorded the live version and closed the rollout checks. The production commit changes only the exam UI, related styles, tests and engineering guide. All server modules are identical to `0037a75`.
- **Verification**
  - [PWA checks](https://github.com/gulijushi-svg/nishi/actions/runs/52998086603) and [deployment](https://github.com/gulijushi-svg/nishi/actions/runs/52998267449) passed on GitHub. Both ran `npm test` with 352 passed, zero failed and zero skipped. The [Gitee mirror](https://github.com/gulijushi-svg/nishi/actions/runs/52998086601) for the release passed.
  - `git diff --exit-code 0037a75 6301cd9 -- pwa/server pwa/deploy .github tests/pwa/teaching-fix.test.mjs` and `git diff --check` passed. HTTPS checks matched all 12 precached assets byte for byte and the service worker after normalizing its generated version. `GET /api/status` returned success and the read-only campus zone list returned three entries.
  - Verified the deployed Home card, link to Exams, return navigation and chronological Study rows in a signed-in browser. Automatic rollover was tested with a simulated clock. No native app release or physical phone test.
- **Deployment Status** Deployed `6301cd9` to [the production PWA](https://app.nishiapp.app/) on 2027-01-01 at 00:20 UTC+8. The server code and electricity function are unchanged.
- **Remaining Issues / Next Steps** None for this rollout.

### 2027-01-01 00:16 (UTC+8) — OpenAI Codex
- **Branch / Base Commit** `release/campus-pwa` @ `0037a75` (dirty during preparation)
- **Scope** `pwa/src/views/HomeView.tsx`, `pwa/src/views/academic/{examTimeline.ts,StudyTabView.tsx,ExamsPage.tsx}`, `pwa/src/styles/{home,grades-exams}.css`, `tests/pwa/{profile-study-ui,grades-exams-ui,campus-api,notices-classroom-ui}.test.mjs` and `README.en.md`.
- **Changes**
  - Home links to the nearest dated exam. Study shows the first two unexpired exams after sorting. All three views refresh at minute boundaries and on resume, keep the cached order intact and display the seat label once.
  - Put date-only entries after scheduled exams on the same day. Keep undated rows available in Exams without inventing a date. Ignore broken backup rows in the reminder.
  - Fixed two date-dependent test fixtures for the release checks. The campus timeout test now uses the Thursday in its fixture and the classroom test selects a different weekday even on Fridays. Server, login, electricity and deployment code are unchanged.
- **Verification**
  - In an isolated release copy with the tracked native logo, Node 24 `npm ci --offline --no-audit --no-fund`, `npx --offline tsc --noEmit`, `npm run build` and `npm run build:electricity` passed. `TZ=Asia/Shanghai npm test` and `TZ=UTC npm test` passed 352/352 each with external calls blocked.
  - `TZ=America/Los_Angeles node --import ../tests/pwa/local-only.mjs --test ../tests/pwa/{profile-study-ui,grades-exams-ui,home-services}.test.mjs` passed 23/23. `git diff --check` passed.
  - Chrome with synthetic responses passed eight viewport and palette combinations, both navigation paths, automatic expiry, resume, offline reload and sync failure. Real student accounts, physical phones and native apps were not tested.
- **Deployment Status** Local only at preparation. Expected production assets are `main-DuwWHB2T.js` and `main-CWJkw2cJ.css`.
- **Remaining Issues / Next Steps** Check hosted CI, deploy the release branch with tests enabled and verify the published assets and service worker.

### 2026-12-31 19:54 (UTC+8) — OpenAI Codex
- **Branch / Base Commit**: `release/campus-pwa` @ `0037a75` (dirty during preparation)
- **Scope**: `pwa/src/views/HomeView.tsx`, `pwa/src/styles/home.css`, `pwa/src/views/academic/{StudyTabView.tsx,ExamsPage.tsx,examTimeline.ts}`, `tests/pwa/profile-study-ui.test.mjs`, `README.en.md`.
- **Changes**:
  - Sort all unexpired exams before taking two for Study. Share date parsing and minute/resume updates with Exams and Home. Keep undated rows after scheduled entries and preserve original cache order.
  - Display the closest dated exam above Home services with countdown, time, location, seat and navigation to Exams. Hide it when no dated exams remain.
- **Verification**:
  - Two new Study cases failed before the fix. In `pwa/`, `node --import ../tests/pwa/local-only.mjs --test ../tests/pwa/{profile-study-ui,grades-exams-ui,home-services}.test.mjs` — PASS (21/21 each in Asia/Shanghai, UTC and America/Los_Angeles).
  - `node node_modules/typescript/bin/tsc --noEmit`, `node node_modules/vite/bin/vite.js build` and `git diff --check` — PASS.
  - Not run locally for this change: full server suite (loopback listen restricted), live account checks or physical device testing.
- **Deployment Status**: Not deployed at preparation time.
- **Remaining Issues / Next Steps**:
  - Confirm hosted checks and the live asset after release.

### 2026-12-31 19:18 (UTC+8) — OpenAI Codex (PWA campus release candidate)
- **Branch / Base Commit**: `release/campus-pwa` @ `68cc8f3` (dirty during integration)
- **Scope**: `pwa/server/` (academic state, teaching, account guards, campus, services, SF and router), `pwa/academicState.js`, `pwa/data.js`, `pwa/package.json`, `pwa/src/` (App, types, API, home, pickup, SF, account views and pickup CSS), `tests/pwa/`, `pwa/README.md` and this guide.
- **Changes**:
  - Integrated the reviewed academic parsing and account-switch safeguards. Sync exams on login and startup, retry when opening an empty list and keep the prior cache on failure.
  - Kept home updates read-only. Preserved SF parcel sync and tracking, disabled identity minting for parcel-only SF login, and limited dynamic identity display to Cainiao and PDD. Both barcode views share one expiring value.
  - A local network guard exposed a race where concurrent mock wash requests could outlive a failed batch. Added a three-request fixture and a loopback-only test preload. Generated synthetic leakage markers at runtime. The SF base client stays unchanged.
  - Kept the existing electricity client, deployment scripts and cloud configuration unchanged. Request-scoped checks discard replies after a teaching account change.
- **Verification**:
  - In `pwa/`, `npm ci --offline --no-audit --no-fund`, `npx tsc --noEmit`, `npm test` (347/347), `npm run build`, `npm run build:electricity` — PASS. Initial type errors and a legacy assertion requiring the SF website link were corrected. One run stopped for an attempted upstream call. The final run passed with external requests blocked and no external attempts observed.
  - External offline acceptance suite via `node --test` — 66/66 in each of UTC, Asia/Shanghai and America/Los_Angeles.
  - `git diff --cached --check`, local workflow freeze comparison against base and isolated production package startup — PASS. Homepage and anonymous daily summary returned 200, unconnected providers returned 401 and unsupported SF identity returned 400.
  - Not run: authenticated upstream requests, physical scans, paid operations, native builds or production deployment at preparation time.
- **Deployment Status**: Not deployed at preparation time. Last verified production workflow run was `52952477021` for the preceding version.
- **Remaining Issues / Next Steps**:
  - Check branch CI and use the manual production workflow with tests enabled. Recheck live assets and routes after deployment.

### 2026-12-31 19:03 (UTC+8) — Claude Code (Added GitHub Actions PWA production deploy workflow on default branch `main`)
- **Branch / Base Commit**: `main` @ `f42c630` (+ this commit); same workflow files pushed on `chore/per-workspace-env` (`772c564`).
- **Scope**: Add `.github/workflows/deploy-pwa.yml` and `scripts/deploy-pwa-remote.sh` so any agent with repository write access can deploy the PWA to production via GitHub Actions (`workflow_dispatch`). No PWA application code, native code, or electricity code changed.
- **Changes**:
  - Added `.github/workflows/deploy-pwa.yml`: `workflow_dispatch` (`branch_to_deploy`, optional emergency `skip_tests`); serialized concurrency group `deploy-pwa-production` (`cancel-in-progress: false`); electricity freeze guard vs `origin/main` (`FETCH_HEAD`); `npm ci`, `tsc --noEmit`, `npm test`, `npm run build` (no SCF build/upload); packs full `server/` + `dist/` + root JS modules + `package.json`; SSH with `StrictHostKeyChecking=yes` using dedicated repo secret `PWA_DEPLOY_SSH_KEY` (plus `PWA_DEPLOY_HOST`, `PWA_DEPLOY_USER`, `PWA_DEPLOY_KNOWN_HOSTS`).
  - Added `scripts/deploy-pwa-remote.sh`: remote electricity equality guard vs live production, isolated smoke test on port 4199 with temp data dir before switching, backup to `/opt/nishi/pwa-backups/gha-*`, atomic `server/` swap, automatic rollback on failure, `.data` key/admin-token integrity check, `root:root 600` electricity env check, live HTTPS byte-match, and read-only `/api/electricity/zones` `items` verification. Never touches `.data/` or `/etc/nishi-pwa-electricity.env`.
  - Dedicated ED25519 deploy keypair `nishi-github-actions-deploy` generated; public key added to `azureuser` `authorized_keys` on the server (existing personal key left intact); private key stored only in GitHub Secrets and temporary local copies deleted. Repository is PUBLIC: secrets stay in encrypted GitHub Secrets and workflow dispatch requires write access.
  - Preserved all existing `main` NishiLang-exclusion and Android 1.3.5 notes unchanged.
- **Verification**:
  - `bash -n scripts/deploy-pwa-remote.sh` — PASS (LF line endings verified in git index); YAML parse — PASS.
  - End-to-end test dispatch of `deploy-pwa.yml` on `main` PASSED: run `52952477021` deployed `e116a4c` (80s total, live HTTPS 200, `master.key`/`admin.token` unchanged, electricity code unchanged and `/api/electricity/zones` verified). Backup at `/opt/nishi/pwa-backups/gha-20261231-110107-e116a4c`.
  - Not run locally: full `npm test` in this workflow-only commit (identical `pwa/` and `tests/pwa/` tree as `f42c630`, which already passed 266/266 in CI run `52888509169`).
- **Deployment Status**: Workflow and GitHub Secrets live; live Azure PWA deployment tested via Actions (verified in Actions run `52952477021`, conclusion success).
- **Remaining Issues / Next Steps**:
  - Agents can deploy with `gh workflow run deploy-pwa.yml --ref main -f branch_to_deploy=main` (or another tested branch).

### 2026-12-31 02:46 (UTC+8) — Claude Code (Fix CI-only PICKUP-06 timeout; pushed `chore` + `main`)
- **Branch / Base Commit**: `main` @ `0ba9969` (+ this commit); cherry-pick of `chore/per-workspace-env` `eb0c4f8` (README conflict resolved to keep `main`'s NishiLang-exclusion wording). Note: the previous entry header time `10:41` was a timezone double-conversion typo; real UTC+8 push time was ~02:41.
- **Scope**: Test-only fix in `tests/pwa/pickup-ui.test.mjs`; push record.
- **Changes**:
  - Both requested pushes completed earlier: `origin/chore/per-workspace-env` -> `6866fcf` and `origin/main` -> `0ba9969` (PWA + tests only, zero NishiLang files on `origin/main`, native mobile sources untouched). Mirror to Gitee passed on both.
  - Fixed GitHub-hosted Linux CI failure `PICKUP-06` (`tests/pwa/pickup-ui.test.mjs`, runs `52887986352` on `chore` and `52888195094` on `main`): PDD QR modal polls at 3000ms, while `mount()`'s `wait` allowed only 200 x 10ms ticks (~2.0s on Linux vs ~3.1s on Windows where timers round up to ~15.6ms). Replaced iteration-count cap with a 6s wall-clock deadline. All assertions unchanged; production code and deployed bundle unchanged.
- **Verification**:
  - `npm test` — PASS (266/266, 0 failed, 0 skipped).
  - `npx tsc --noEmit` — PASS (0 errors).
  - Not run: native Android/iOS/Harmony local builds, live logins/transactions. Electricity untouched.
- **Deployment Status**: Pushed to GitHub (`chore/per-workspace-env` and `main`); live Azure bundle unchanged (already runs this exact PWA build from 2026-12-30 07:40 UTC).
- **Remaining Issues / Next Steps**:
  - Verify new GitHub Actions `PWA checks` runs pass on both branches; `Android Build & Unit Tests` (`52888195180`) was still in progress on `0ba9969`.

### 2026-12-31 10:41 (UTC+8) — Claude Code (PWA-only merge to `main`, NishiLang excluded)
- **Branch / Base Commit**: `main` @ `origin/main` `d681ce5` (merged PWA-only content of `chore/per-workspace-env` `48ef412` and `6866fcf`; pushed to `origin/main` after local CI checks)
- **Scope**: Merge ONLY `pwa/` and `tests/pwa/` changes from `chore/per-workspace-env` into `main` per user request (`把 chore 推上去，pwa 的改动合到 main 也推一下，不要 nishilang`). Strictly excludes NishiLang (`nishi-spec/`, `tools/nishilang/`, `app/**/generated/`, `ios/**/generated/`, `harmony/**/generated/`, `NishiRollout.*`) and all Android/iOS/Harmony native changes (so `main` keeps native Android `1.3.5` hardening, empty-classroom/personalization features, etc.).
- **Changes**:
  - `chore/per-workspace-env` (`6866fcf`, including `48ef412`) pushed to `origin/chore/per-workspace-env`.
  - Applied clean PWA-only diff (`40` files under `pwa/` and `tests/pwa/`, including new `pwa/public/alipay-cashier.html` and `.js`): wash addons `attachList/v3` + Alipay cashier bridge page, Android 1.3.5 wash pending-trade journal/reconciliation parity, wash false-401 / addon fail-closed / BottomSheet fixes, water concurrent-start & session-change protection, and full SF/PDD/Taobao pickup parity fixes.
  - Updated `README.en.md` status header, PWA matrix row, section 5 live snapshot and this changelog entry only; all NishiLang exclusion rows/notes on `main` preserved verbatim.
- **Verification**:
  - On clean `main` worktree (`C:/Users/guanj/orca/nishi-main-merge`) with PWA patch applied:
    - `cd pwa && npx tsc --noEmit` — PASS (0 errors).
    - `npm test` — PASS (**266/266**, 0 failed, 0 skipped).
    - `npm run build` — PASS (produces `main-Dwaoiv6L.js` and `main-CqFk-Qit.css`, byte-identical to live Azure assets).
    - `npm run build:electricity` — PASS (local ZIP only; electricity code unchanged, SCF not re-uploaded).
  - Verified `git status` / tree on `main` worktree contains **zero** NishiLang files (`nishi-spec/`, `tools/nishilang/`, `*/generated/`) and zero native (`app/`, `ios/`, `harmony/`) diffs.
  - Hosted CI runs triggered by push: PWA checks on `chore/per-workspace-env` (commit `6866fcf`) and `main` (this merge commit).
- **Deployment Status**: Pushed to GitHub (`origin/chore/per-workspace-env` and `origin/main`). Azure production `https://app.nishiapp.app` already runs the byte-identical PWA build (deployed 2026-12-30 07:40 UTC); **not re-deployed or restarted in this merge turn**.
- **Remaining Issues / Next Steps**:
  - Real-device user confirmation (Alipay cashier popup, wash pay/cancel, SF/PDD login sync, water machine start).
  - `main` native Android remains `1.3.5` (already has Kotlin `WashPendingReconcile` / `WashStore` hardening); PWA mirrors those contracts in TypeScript.

### 2026-12-27 23:18 (UTC+8) — Claude Code (Merge `chore` into `main`, exclude NishiLang, push `main`)
- **Branch / Base Commit**: `main` @ merge commit `2e6c24e` (clean for tracked files; `local.properties` & `node_modules/` gitignored). Merged into `main` before merge: local `main` (`c0618ab`), `origin/main` (`eda6552`), and `chore/per-workspace-env` (`5daab4b`).
- **Scope**: Merge `chore/per-workspace-env` into `main` and push to `origin/main` per user request (`把 chore 合到 main 上也推一下`), with explicit user instruction `no nishilang` during conflict resolution. Documentation `README.en.md` updated on `main` in the commit immediately following `2e6c24e`.
- **Changes**:
  - Local `main` (`c0618ab`, branched at `410b5b0`) had diverged from `origin/main` (`eda6552`, 16 commits including 1.3.4/1.3.5 hardening, PR #69/#71, Android version `1.3.5 (58)`). Local `main` ahead commits comprised 5 Wave 1/2 feature commits (empty-classroom data/UI, personalization data/UI + merge commits) and 3 NishiLang rollout commits (`d68ea95`, `52c29d7`, `c0618ab`).
  - A trial merge with NishiLang produced conflicts in `TimetableApp.kt`, `PddAdapter.kt`, `PocketLinks.kt`, `NoticeFormat.kt` because NishiRollout default mode (`NISHI_PRIMARY`) routes production calls to `nishi-spec` generated parsers that did not contain `origin/main` 1.3.4/1.3.5 native security hardening (`isTrustedWebUrl` backslash/trailing-dot origin bypass, PDD error sanitization, etc.).
  - Per user instruction `no nishilang`, reverted `c0618ab`, `52c29d7`, `d68ea95` on `main` before merging (`bc98762`); verified **0** tracked files matching `nishi-spec/`, `tools/nishilang/`, `*/generated/`, `NishiRollout` and **0** code references to `NishiRollout`/`nishilang` in `app/`, `ios/`, `harmony/` (Android/iOS/Harmony iOS & Harmony files return byte-identical to `origin/main` except nothing — `git diff origin/main..HEAD -- ios/ harmony/` is empty).
  - Merged `origin/main` into `main` (`b86a05b`) — single conflict in `TimetableApp.kt` resolved by keeping both `NoteReminders.clearNotesAndCancel(appContext)` (1.3.4 alarm-lock fix) and `mediaPhotos.clearAvatar()` (personalization avatar cleanup on sign-out); `notes.clear()` dropped because `clearNotesAndCancel` clears the same `CourseNoteStore` inside the alarm lock. All other `origin/main` native parsers kept intact (`PocketLinks`, `NoticeFormat`, `PddAdapter` etc.).
  - Merged `chore/per-workspace-env` (`5daab4b`) into `main` (`2e6c24e`) cleanly with `--no-ff` (PWA, PWA CI workflow, `AGENTS.md`, `README.en.md`, Orca per-workspace recipe). This is a **fast-forward** over `origin/main` (`eda6552` is an ancestor), so no force-push was needed.
  - NishiLang remains available on `chore/per-workspace-env` (`origin/chore/per-workspace-env`, tip `5daab4b`); that branch was not modified or force-pushed.
- **Verification**:
  - On merged `main` (`2e6c24e`), local Windows JDK 17 + Android SDK (from `local.properties`): `./gradlew.bat --no-daemon testDebugUnitTest` — **BUILD SUCCESSFUL in 5m 5s (exit 0)**; JUnit XML summary: **67 test classes, 497 tests, 0 failures, 0 errors, 1 skipped** (credential-gated live Xuexitong test).
  - `TZ=Asia/Shanghai node harmony/scripts/check.mjs` on merged `main`: **513/513 pass** (0 fail, 0 skipped; the 79 tests fewer than the earlier 592 count are NishiLang-generated contract tests that are intentionally absent with NishiLang).
  - `cd pwa && npm ci && npm test` on merged `main`: **166/166 pass** (0 fail, 0 skipped).
  - `git merge-base --is-ancestor origin/main HEAD` — PASS (`origin/main` ancestor check confirmed before push).
  - GitHub-hosted CI triggered by pushing `main`: Android Build & Unit Tests (paths include `app/**`), PWA checks (paths include `pwa/**`), Mirror to Gitee. iOS and Harmony workflows do not trigger because `ios/**` and `harmony/**` are unchanged vs `origin/main` (`ios-build.yml` / `harmony-check.yml` path filters). Hosted runs for merge push (`7dce882`): **PWA checks** run [`52129447826`](https://github.com/gulijushi-svg/nishi/actions/runs/52129447826) **success**; **Mirror to Gitee** run [`52129447733`](https://github.com/gulijushi-svg/nishi/actions/runs/52129447733) **success**; **Android Build & Unit Tests** run [`52129447714`](https://github.com/gulijushi-svg/nishi/actions/runs/52129447714) **success** (`unit tests + debug/release build` passed in 15m35s — unit tests, assembleDemo + lintDebug, assembleDebug, assembleQa, assembleRelease; `review`/`pickup`/`pickup-ui` skipped by workflow conditions). Subsequent README-only push `e3912c9` triggered Mirror to Gitee [`52130851111`](https://github.com/gulijushi-svg/nishi/actions/runs/52130851111) **success** (no Android/PWA re-run needed for `*.md`-only change).
  - **Not run**: iOS Xcode/Swift tests (macOS toolchain not required — `ios/` unchanged vs `origin/main`), Android `lintDebug`/`assembleRelease` locally (covered by hosted `android-build.yml` on `main`), physical device tests.
- **Deployment Status**: `Pushed to origin/main` (fast-forward `eda6552..7dce882`) and `origin/chore/per-workspace-env` unchanged at `5daab4b`. Azure production PWA is unchanged (already running `63d5455` runtime build; `main` merge does not deploy to Azure). No Git tag or GitHub Release created (`release.yml` is `workflow_dispatch` only). Gitee mirror updated automatically by `mirror-to-gitee.yml`.
- **Remaining Issues / Next Steps**:
  - NishiLang remains only on `chore/per-workspace-env`; if it is ever brought back to `main`, its specs must first be updated to match `origin/main`'s native security fixes and reconciled with the user's `no nishilang` decision.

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
