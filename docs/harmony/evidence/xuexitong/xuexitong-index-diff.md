# task-7 学习通接入：建议的 Index.ets / UI diff（未落盘，仅建议）

> 本文件只是给 lead/后续 UI hook 的建议，**未改 Index.ets / TeachingLoginScreen.ets**。
> 当前 Index.ets 被 task-6 改写中（3856f4f 之后的 working tree），行号以实际为准。

## 已准备的 adapter

`harmony/entry/src/main/ets/features/study/XuexitongNoticeAdapter.ets`（本 task 新增）：

```ts
export function xuexitongNoticeRecord(notice: XuexitongNotice): AcademicRecord
export function xuexitongNoticeData(notices: XuexitongNotice[], received?: number): AcademicData
export async function loadXuexitongNotices(client: XuexitongClient, maxPages?: number): Promise<AcademicData>
```

## 建议的最小 hook（需 lead 确认）

1. `Index.ets` 顶部 imports：
   ```ts
   import { XuexitongClient } from '../features/study/XuexitongClient'
   import { XuexitongHttps, XuexitongAes } from '../features/study/XuexitongNative'
   import { loadXuexitongNotices } from '../features/study/XuexitongNoticeAdapter'
   ```
2. `Index` state（不要直接 `setOrCreate('nishiXuexitongConnected', true)` 除非 XuexitongClient.login 已 resolve）：
   ```ts
   @State private xuexitongClient: XuexitongClient | undefined = undefined
   ```
3. 登录成功处（未来学习通登录 UI 调用 `await client.login(account,password)` 成功后）：
   ```ts
   this.xuexitongClient = client
   AppStorage.setOrCreate<boolean>('nishiXuexitongConnected', true)
   AppStorage.setOrCreate<string>('nishiXuexitongIdentity', await xuexitongOwner(account)) // 可复用 owner = sha256 前缀，需新增
   ```
   失败时不要 set；`xuexitongHelp(error.message)` 给人话。
4. `Index.ets` 两处 `NoticeCenter({...})`（3856f4f 版本约 356-361、571-576；task-6 修改后可能移动）各加：
   ```ts
   loadNotices: async () => {
     if (this.xuexitongClient === undefined) throw new Error('SESSION_REQUIRED')
     return await loadXuexitongNotices(this.xuexitongClient, 2)
   }
   ```
5. 若还没接登录 UI，**不要**只传 `loadNotices`（`NoticeCenter.refreshNotices` 还要求 `this.connected === true && this.owner !== ''`，否则永远不调用；见 NoticeCenter.ets:154）。
6. `StudyPage.loadAcademic` 不用传：notices 走 NoticeCenter 的 `loadNotices` 即可；课表接入需另写 `XuexitongFullSchedule -> ScheduleData` 的映射（尚未做）。
7. Cookie 持久化：本 task 未做 `XuexitongSessionStore`；`XuexitongClient.cookies()` 返回 JSON 数组，`seedCookies(json)` 可恢复（可放 AssetStore alias `nishi.xuexitong.session.v1`，不要存密码）。若只做进程内 session，本轮不要声称“记住登录”。

## 尚未做（明确）

- `XuexitongNoticeAdapter` 已做并测（2 tests）；`XuexitongNotice -> AcademicRecord` fields：key=`id:<id>`、title、detail、owner、time、publishedAt、unread、category 中文、course、attachment、taskKind/group（work id 用 `taskrefId`）。
- 未做 `XuexitongFullSchedule -> ScheduleData`（待 UI hook）。
- 未做登录 UI（TeachingLoginScreen 是 task-6 的写范围；本 task 不改）。
- 未做持久化 session store。
- `XuexitongNative.ets` 未 SDK/模拟器验证。
