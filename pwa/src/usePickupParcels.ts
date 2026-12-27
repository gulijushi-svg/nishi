import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { api } from './api'
import { dedupeParcels, hasUsableCode } from './pickupGroups'
import {
  applyPickupOverrides, readPickupOverrides, updatePickupOverride, type PickupOverrideMap,
} from './pickupOverrides'
import type { AccountsSummary, ParcelItem } from './types'

type RemoteState = {
  session: AbortSignal
  items: ParcelItem[]
  extras: ParcelItem[]
  syncing: boolean
  error: string
}

function waybill(p: ParcelItem) {
  return p.trackingNo?.trim().toUpperCase()
}

// Opaque hashed bucket key so neither phone numbers nor nicknames appear in localStorage.
function opaqueBucket(raw: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return `b${h.toString(16)}`
}
function overrideBucketKeys(pickup?: AccountsSummary['pickup']) {
  const keys: string[] = []
  const t = pickup?.taobao
  if (t?.connected) keys.push(opaqueBucket(`tb:${t.mobile || ''}:${t.nick || ''}`))
  const s = pickup?.sf
  if (s?.connected) keys.push(opaqueBucket(`sf:${s.phone || s.mobile || ''}`))
  const p = pickup?.pdd
  if (p?.connected) keys.push(opaqueBucket(`pdd:${p.userId || p.nickname || ''}`))
  return keys.length ? keys : ['default']
}

// Merge override maps from every connected platform bucket (latest timestamp wins)
// so linking Taobao after PDD never hides marks made while PDD was the only account.
function mergeOverrideMaps(maps: PickupOverrideMap[]): PickupOverrideMap {
  const merged: PickupOverrideMap = { picked: {}, deleted: {} }
  for (const m of maps) {
    for (const [k, ts] of Object.entries(m.picked || {})) {
      if (ts > (merged.picked[k] || 0)) merged.picked[k] = ts
    }
    for (const [k, ts] of Object.entries(m.deleted || {})) {
      if (ts > (merged.deleted[k] || 0)) merged.deleted[k] = ts
    }
  }
  return merged
}

// Keep synced parcels out of AppState, which is both persisted and exported.
// A fresh signal scopes all pending reads to one login, even on re-login with
// the same display name and phone. It carries no account data.
export function usePickupParcels(local: ParcelItem[], pickup: AccountsSummary['pickup']) {
  const account = pickup?.taobao
  const controller = useMemo(() => new AbortController(), [
    account?.connected, account?.mobile, account?.nick,
  ])
  const session = controller.signal
  const [remote, setRemote] = useState<RemoteState | null>(null)
  const current = remote?.session === session ? remote : null
  const bucketKeysKey = JSON.stringify(overrideBucketKeys(pickup))
  const [overrides, setOverrides] = useState<PickupOverrideMap>(() => readPickupOverrides('default'))

  const sfConnected = Boolean(pickup?.sf?.connected)
  const sfKey = `${pickup?.sf?.phone || ''}:${pickup?.sf?.mobile || ''}`
  const pddConnected = Boolean(pickup?.pdd?.connected)
  const pddKey = `${pickup?.pdd?.userId || ''}:${pickup?.pdd?.nickname || ''}`

  useLayoutEffect(() => {
    const keys: string[] = JSON.parse(bucketKeysKey)
    setOverrides(mergeOverrideMaps(keys.map(k => readPickupOverrides(k))))
  }, [bucketKeysKey])

  useLayoutEffect(() => {
    setRemote(null)
    return () => controller.abort()
  }, [controller])

  // Clear secondary platform items immediately when those platforms disconnect.
  useEffect(() => {
    if (!sfConnected) setRemote(prev => prev ? { ...prev, extras: prev.extras.filter(i => i.source !== 'sf') } : prev)
  }, [sfConnected, sfKey])
  useEffect(() => {
    if (!pddConnected) setRemote(prev => prev ? { ...prev, extras: prev.extras.filter(i => i.source !== 'pdd') } : prev)
  }, [pddConnected, pddKey])

  // Clear all in-memory remote codes when another tab logs out / resets pickup.
  useEffect(() => {
    const onReset = () => {
      setRemote(prev => prev ? { ...prev, items: [], extras: [] } : prev)
    }
    window.addEventListener('nishi:pickup-expired', onReset)
    return () => window.removeEventListener('nishi:pickup-expired', onReset)
  }, [])

  // Cross-platform pickup-code backfill for parcels missing a real code.
  // Runs after the list renders; only queries platforms the user explicitly connected.
  const backfillAbort = useRef<AbortController | null>(null)
  useEffect(() => () => backfillAbort.current?.abort(), [])
  const backfill = useCallback(async (base: ParcelItem[]) => {
    backfillAbort.current?.abort()
    const ac = new AbortController()
    backfillAbort.current = ac
    if (!sfConnected && !pddConnected) return
    const missing = base.filter(p => p.source === 'taobao' && p.status === '待取件' && !hasUsableCode(p) && waybill(p)).slice(0, 4)
    for (const item of missing) {
      if (ac.signal.aborted) return
      const no = waybill(item)!
      const candidates: { source: 'pdd' | 'sf'; url: string }[] = []
      if (pddConnected) candidates.push({ source: 'pdd', url: '/api/pickup/pdd/search' })
      if (sfConnected) candidates.push({ source: 'sf', url: '/api/pickup/sf/search' })
      for (const c of candidates) {
        if (ac.signal.aborted) break
        try {
          const res = await api<{ item?: ParcelItem | null }>(c.url, { trackingNo: no }, ac.signal)
          if (ac.signal.aborted) break
          if (res?.item?.code && hasUsableCode(res.item)) {
            setRemote(prev => prev ? { ...prev, items: prev.items.map(x => waybill(x) === no ? { ...x, code: res.item!.code } : x) } : prev)
            break
          }
        } catch { /* ignore lookup failure silently */ }
      }
    }
  }, [sfConnected, pddConnected])

  // Coalesce concurrent extras syncs (mount effect + sync()) so PDD's rate-limited
  // dual-source pull never runs twice back-to-back through the shared queue.
  // Read connection flags through a ref so callbacks captured before a login
  // (e.g. onConnected) never run against a stale pddConnected=false snapshot.
  const flagsRef = useRef({ sfConnected, pddConnected })
  flagsRef.current = { sfConnected, pddConnected }
  const extrasInflight = useRef<Promise<number> | null>(null)
  const syncExtras = useCallback(async (signal?: AbortSignal): Promise<number> => {
    if (extrasInflight.current) return extrasInflight.current
    const run = runSyncExtras(signal).finally(() => { extrasInflight.current = null })
    extrasInflight.current = run
    return run
  }, [])

  const runSyncExtras = async (signal?: AbortSignal): Promise<number> => {
    const { sfConnected: sfNow, pddConnected: pddNow } = flagsRef.current
    const tasks: Promise<ParcelItem[]>[] = []
    if (sfNow) {
      tasks.push(
        api<{ items?: ParcelItem[] }>('/api/pickup/sf/packages', undefined, signal)
          .then(r => (r.items || []).map(p => ({ ...p, source: 'sf' as const })))
          .catch(() => []),
      )
    }
    if (pddNow) {
      tasks.push(
        api<{ items?: ParcelItem[] }>('/api/pickup/pdd/packages', undefined, signal)
          .then(r => (r.items || []).map(p => ({ ...p, source: 'pdd' as const })))
          .catch(() => []),
      )
    }
    if (!tasks.length) {
      setRemote(prev => prev ? { ...prev, extras: [] } : prev)
      return 0
    }
    const lists = await Promise.all(tasks)
    const merged = lists.flat()
    setRemote(prev => {
      if (prev && (signal?.aborted)) return prev
      const base: RemoteState = prev || { session, items: [], extras: [], syncing: false, error: '' }
      return { ...base, extras: merged }
    })
    return merged.length
  }

  // Automatically fetch connected secondary platforms' packages on login / restore.
  useEffect(() => {
    const ac = new AbortController()
    if (sfConnected || pddConnected) void syncExtras(ac.signal)
    return () => ac.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sfConnected, sfKey, pddConnected, pddKey])

  const sync = async () => {
    if (session.aborted || current?.syncing) return
    setRemote({ session, items: current?.items ?? [], extras: current?.extras ?? [], syncing: true, error: '' })
    const extraCount = await syncExtras()
    let count: number | undefined
    if (!account?.connected) {
      // No Taobao account: keep the secondary platforms' extras we just fetched.
      setRemote(prev => ({
        session,
        items: [],
        extras: prev?.session === session ? prev.extras : [],
        syncing: false,
        error: '',
      }))
      return extraCount
    }
    try {
      const { items } = await api<{ items: ParcelItem[] }>('/api/pickup/taobao/packages', undefined, session)
      if (session.aborted) return
      if (!Array.isArray(items)) throw new Error('未收到有效的包裹列表')
      setRemote(prev => ({ session, items, extras: prev?.session === session ? prev.extras : [], syncing: false, error: '' }))
      count = items.length
      void backfill(items)
    } catch (err) {
      if (session.aborted) return
      const error = err instanceof Error ? err.message : '同步包裹失败'
      setRemote(prev => prev?.session === session ? { ...prev, syncing: false, error } : prev)
    }
    return count
  }

  // Wait for the confirmed account, including a session restored by bootstrap.
  useEffect(() => { if (account?.connected) void sync() }, [session])

  const parcels = useMemo(() => {
    const localOvr: ParcelItem[] = local
    const baseItems = current?.items ?? []
    const extras = current?.extras ?? []
    const remoteVisible = [...baseItems, ...extras]
    const numbersWithCode = new Set(
      remoteVisible.filter(p => p.status === '待取件' && hasUsableCode(p)).map(waybill).filter(Boolean),
    )
    // A matching local handwritten/SMS record is hidden only while a synced copy WITH a real code is pending.
    const mergedLocal = localOvr.filter(item => !numbersWithCode.has(waybill(item)))
    const all = dedupeParcels([...remoteVisible, ...mergedLocal])
    return applyPickupOverrides(all, overrides)
  }, [current?.items, current?.extras, local, overrides])

  const update = (change: (items: ParcelItem[]) => ParcelItem[]) => {
    if (session.aborted) return
    setRemote(prev => prev ? {
      ...prev,
      items: change(prev.items),
      extras: change(prev.extras),
    } : prev)
  }

  return {
    session, parcels, sync, syncing: Boolean(current?.syncing), error: current?.error,
    upsert: (item: ParcelItem) => update(items => [item, ...items.filter(p => waybill(p) !== waybill(item))]),
    update,
    syncExtras,
    overrides,
    applyLocalAction: (item: ParcelItem, action: 'pick' | 'restore' | 'delete' | 'undelete') => {
      const keys = JSON.parse(bucketKeysKey) as string[]
      const maps = keys.map(k => updatePickupOverride(item, action, k))
      setOverrides(mergeOverrideMaps(maps))
    },
  }
}
