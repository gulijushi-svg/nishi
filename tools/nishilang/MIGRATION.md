# NishiLang migration roadmap

All pilot and planned domains are implemented as NishiLang modules with contract tests and
three-platform differential parity suites, isolated from existing shipping call sites:

- `nishi-spec/electricity.nishi` (`NishiElectricity`) — WMXY dorm electricity pilot
- `nishi-spec/classroom.nishi` (`NishiClassroom`) — ZFSoft empty classroom pilot
- `nishi-spec/xuexitong.nishi` (`NishiXuexitong`) — Xuexitong notice formatting, merge, tasks & schedule changes
- `nishi-spec/pickup.nishi` (`NishiPickup`) — Express Pickup waybill/code/SMS/notification/platform parsers & login URL guards
- `nishi-spec/pocket.nishi` (`NishiPocket`) — PU Pocket identity, links, QR, protocol parsers & calendar helpers
- `nishi-spec/credit.nishi` (`NishiCredit`) — PU Credit Recognition read core (iOS reference; ready-made Android layer + iOS/Harmony parity)

Generated request builders return typed request values. Native transport invokes those builders and
owns IO, redirects and session state. Typed `extern fn` declarations on `Host` cover only operations
the DSL calls directly, such as envelope crypto or signing helpers. UI, sessions, alarms, WebViews,
crypto/signing and OS integrations stay wholly native.

## Gates and rollback
- Each domain ships with a `.nishi` module, a `.nishi.test` companion and synthetic fixtures.
  Exclude live accounts, captured traffic and probe data.
- Require differential parity against Kotlin, Swift and TypeScript references on identical synthetic
  inputs. Lower tests to JUnit 4, XCTest and Node suites, then promote only when all suites and parity
  reports pass.
- Roll out through fixture parity, cross-language parity, payload-free shadow counters, internal flag
  and staged flag. Rollback flips the flag to the native parser with storage unchanged.

## Xuexitong (Implemented — `nishi-spec/xuexitong.nishi`)
Covers `NoticeFormat`, `NoticeMerge`, and `NoticeExtract` (`buildTasks` and `buildChanges`), verified
against `app/src/test/resources/xuexitong-notices.json` (13 notices → 6 tasks and 5 changes) on
Android, iOS and HarmonyOS. Period parsing follows the Android reference rule (`1..12`), and
date-only `parseTime` strings follow Android `LocalDateTime` parity.

## Express Pickup (Implemented — `nishi-spec/pickup.nishi`)
Covers `WaybillNumbers`, `PickupCodes`, `SmsCodeExtractor` (`extract`/`extractFromNotification`),
`SfAdapter` (`build`/`sfPickup`), `PddAdapter` (`sanitizePddError`/`pddIdentity`/`pddPickup`),
`TaobaoAdapter.matchSearch`, and `PickupOrigins.acceptsLoginUrl`. Harmony boundary adapters normalize
empty-string defaults, omitted `fetchDeadline`, and lowercase platform IDs against canonical
nullable Android/iOS models and uppercase platform IDs.

## PU Pocket & Credit Recognition (Implemented — `nishi-spec/pocket.nishi` & `nishi-spec/credit.nishi`)
`pocket.nishi` covers `PocketIdentity`, `PocketLinks` (strict Android 4-host `isTrustedWebUrl`
rejecting trailing dots, plus recursive `ExtPar`/`param` share link extraction), `PocketFeatures`
(`classWebUrl`, QR parsing/freshness, calendar helpers), `PocketLocation.pocketPlaceText`, and
school/activity/detail/notice/member/sign/tribe/stats/message/entry parsers. Credit recognition is
isolated in `credit.nishi` (`NishiCredit`, iOS reference with Harmony `auditList` fallback) so
3-way Android/iOS/Harmony parity on `pocket.nishi` remains clean while providing a ready-made
generated credit layer across all three platforms.
