import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { api, ApiError } from './api'
import { dedupeParcels, hasUsableCode, isSfWaybill } from './pickupGroups'
import {
  applyPickupOverrides, parcelKey, readPickupOverrides, updatePickupOverride, type PickupOverrideMap,
} from './pickupOverrides'
import type { AccountsSummary, ParcelItem } from './types'

type RemoteState = {
  session: AbortSignal
  items: ParcelItem[]
  extras: ParcelItem[]
  syncing: boolean
  error: string
}

type ExtraTaskResult = {
  platform: 'sf' | 'pdd'
  items?: ParcelItem[]
  failedSources?: string[]
  channelStatus?: {
    mimpAuthFailed?: boolean
    yjyAuthFailed?: boolean
    clearedMimp?: boolean
    clearedYjy?: boolean
  }
  status401?: boolean
  error?: string
}

export type PickupSyncResult = {
  count: number
  extrasCount: number
  failedPlatforms: ('sf' | 'pdd' | 'taobao')[]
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

function linkSignals(a: AbortSignal, b?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
  const ac = new AbortController()
  const abort = () => ac.abort()
  if (a.aborted || b?.aborted) ac.abort()
  else {
    a.addEventListener('abort', abort, { once: true })
    b?.addEventListener('abort', abort, { once: true })
  }
  return {
    signal: ac.signal,
    cleanup: () => {
      a.removeEventListener('abort', abort)
      b?.removeEventListener('abort', abort)
    },
  }
}

// Keep synced parcels out of AppState, which is both persisted and exported.
// A fresh signal scopes all pending reads to one login, even on re-login with
// the same display name and phone. It carries no account data.
export function usePickupParcels(local: ParcelItem[], pickup: AccountsSummary['pickup']) {
  const account = pickup?.taobao
  const sfConnected = Boolean(pickup?.sf?.connected)
  const sfKey = `${pickup?.sf?.phone || ''}:${pickup?.sf?.mobile || ''}`
  const pddConnected = Boolean(pickup?.pdd?.connected)
  const pddKey = `${pickup?.pdd?.userId || ''}:${pickup?.pdd?.nickname || ''}`
  const controller = useMemo(() => new AbortController(), [
    account?.connected, account?.mobile, account?.nick,
    sfConnected, sfKey, pddConnected, pddKey,
  ])
  const session = controller.signal
  const [remote, setRemote] = useState<RemoteState | null>(null)
  const current = remote?.session === session ? remote : null
  const bucketKeysKey = JSON.stringify(overrideBucketKeys(pickup))
  const [overrides, setOverrides] = useState<PickupOverrideMap>(() => readPickupOverrides('default'))
  const [extrasError, setExtrasError] = useState('')
  const extrasErrorRef = useRef('')
  const extrasFailedRef = useRef<('sf' | 'pdd')[]>([])
  const updateExtrasError = (msg: string, failed: ('sf' | 'pdd')[] = []) => {
    extrasErrorRef.current = msg
    extrasFailedRef.current = failed
    setExtrasError(msg)
  }

  useLayoutEffect(() => {
    const keys: string[] = JSON.parse(bucketKeysKey)
    setOverrides(mergeOverrideMaps(keys.map(k => readPickupOverrides(k))))
  }, [bucketKeysKey])

  useLayoutEffect(() => {
    setRemote(null)
    updateExtrasError('')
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
      updateExtrasError('')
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
      if (ac.signal.aborted || session.aborted) return
      const no = waybill(item)!
      const candidates: { source: 'pdd' | 'sf'; url: string }[] = []
      if (pddConnected) candidates.push({ source: 'pdd', url: '/api/pickup/pdd/search' })
      if (sfConnected && isSfWaybill(no)) candidates.push({ source: 'sf', url: '/api/pickup/sf/search' })
      for (const c of candidates) {
        if (ac.signal.aborted || session.aborted) break
        try {
          const res = await api<{ item?: ParcelItem | null }>(c.url, { trackingNo: no }, ac.signal)
          if (ac.signal.aborted || session.aborted) break
          if (res?.item?.code && hasUsableCode(res.item)) {
            setRemote(prev => prev && prev.session === session ? { ...prev, items: prev.items.map(x => waybill(x) === no ? { ...x, code: res.item!.code } : x) } : prev)
            break
          }
        } catch { /* ignore lookup failure silently */ }
      }
    }
  }, [sfConnected, pddConnected, session])

  // Coalesce concurrent extras syncs (mount effect + sync()) so PDD's rate-limited
  // dual-source pull never runs twice back-to-back through the shared queue.
  // Coalescing is scoped per session so a new account never reuses the old one's request.
  const flagsRef = useRef({ sfConnected, pddConnected })
  flagsRef.current = { sfConnected, pddConnected }
  const extrasInflight = useRef<{ session: AbortSignal; promise: Promise<number> } | null>(null)

  const runSyncExtras = async (runSession: AbortSignal, outerSignal?: AbortSignal): Promise<number> => {
    const { signal, cleanup } = linkSignals(runSession, outerSignal)
    try {
      if (signal.aborted) return 0
      const { sfConnected: sfNow, pddConnected: pddNow } = flagsRef.current
      const tasks: Promise<ExtraTaskResult>[] = []
      if (sfNow) {
        tasks.push(
          api<{ items?: ParcelItem[]; failedSources?: ('mimp' | 'yjy')[]; channelStatus?: ExtraTaskResult['channelStatus'] }>('/api/pickup/sf/packages', undefined, signal)
            .then(r => ({
              platform: 'sf' as const,
              items: (r.items || []).map(p => ({ ...p, source: 'sf' as const })),
              failedSources: Array.isArray(r.failedSources) ? r.failedSources : undefined,
              channelStatus: r.channelStatus,
            }))
            .catch((err: unknown) => ({
              platform: 'sf' as const,
              status401: err instanceof ApiError && err.status === 401,
              error: err instanceof Error ? err.message : '同步失败',
            })),
        )
      }
      if (pddNow) {
        tasks.push(
          api<{ items?: ParcelItem[] }>('/api/pickup/pdd/packages', undefined, signal)
            .then(r => ({ platform: 'pdd' as const, items: (r.items || []).map(p => ({ ...p, source: 'pdd' as const })) }))
            .catch((err: unknown) => ({
              platform: 'pdd' as const,
              status401: err instanceof ApiError && err.status === 401,
              error: err instanceof Error ? err.message : '同步失败',
            })),
        )
      }
      if (!tasks.length) {
        if (!signal.aborted) {
          updateExtrasError('')
          setRemote(prev => prev ? { ...prev, extras: prev.extras.filter(i => (i.source !== 'sf' || sfNow) && (i.source !== 'pdd' || pddNow)) } : prev)
        }
        return 0
      }
      const results = await Promise.all(tasks)
      if (signal.aborted || runSession.aborted) return 0
      const failedResults = results.filter(r => !r.items && (r.error || r.status401))
      const failedLabels = failedResults
        .map(r => `${r.platform === 'pdd' ? '拼多多' : '顺丰'}：${r.error || '同步失败'}`)
      updateExtrasError(failedLabels.join('；'), failedResults.map(r => r.platform))
      let mergedCount = 0
      setRemote(prev => {
        if (signal.aborted || runSession.aborted) return prev
        const base: RemoteState = prev?.session === runSession
          ? prev
          : { session: runSession, items: [], extras: [], syncing: false, error: '' }
        const existing = base.extras
        const nextExtras: ParcelItem[] = []
        for (const platform of ['sf', 'pdd'] as const) {
          const connectedNow = platform === 'sf' ? flagsRef.current.sfConnected : flagsRef.current.pddConnected
          if (!connectedNow) continue
          const r = results.find(x => x.platform === platform)
          if (r?.items) {
            let items = r.items
            // Partial SF source failure (200 with failedSources): keep cached items for the failed
            // channel unless that channel's auth failed / credentials were cleared.
            if (platform === 'sf' && r.failedSources && r.failedSources.length > 0) {
              const keepMimp = r.failedSources.includes('mimp') && !r.channelStatus?.mimpAuthFailed && !r.channelStatus?.clearedMimp
              const keepYjy = r.failedSources.includes('yjy') && !r.channelStatus?.yjyAuthFailed && !r.channelStatus?.clearedYjy
              if (keepMimp || keepYjy) {
                const seen = new Set(items.map(i => `${i.id || ''}|${i.trackingNo}|${i.code}`))
                const retained = existing.filter(i => {
                  if (i.source !== 'sf') return false
                  const isMimp = i.rawMeta?.mimp === true
                  const isYjy = i.rawMeta?.stationType === 'YJY'
                  if (!((keepMimp && isMimp) || (keepYjy && isYjy))) return false
                  const key = `${i.id || ''}|${i.trackingNo}|${i.code}`
                  if (seen.has(key)) return false
                  seen.add(key)
                  return true
                })
                items = [...items, ...retained]
              }
            }
            nextExtras.push(...items)
          }
          else if (r?.status401) {
            // Revoked session (401): drop that platform's cached extras (Android clearUnavailablePlatform).
          } else {
            // Transient failure (429 / 5xx / network): preserve previously synced items for that platform.
            nextExtras.push(...existing.filter(i => i.source === platform))
          }
        }
        mergedCount = nextExtras.length
        return { ...base, extras: nextExtras }
      })
      return mergedCount
    } finally {
      cleanup()
    }
  }

  const syncExtras = useCallback(async (signal?: AbortSignal): Promise<number> => {
    if (session.aborted) return 0
    if (extrasInflight.current?.session === session) return extrasInflight.current.promise
    const run = runSyncExtras(session, signal).finally(() => {
      if (extrasInflight.current?.promise === run) extrasInflight.current = null
    })
    extrasInflight.current = { session, promise: run }
    return run
  }, [session])

  // Automatically fetch connected secondary platforms' packages on login / restore.
  useEffect(() => {
    const ac = new AbortController()
    if (sfConnected || pddConnected) void syncExtras(ac.signal)
    return () => ac.abort()
  }, [sfConnected, sfKey, pddConnected, pddKey, syncExtras])

  const sync = async (): Promise<PickupSyncResult | undefined> => {
    if (session.aborted || current?.syncing) return
    setRemote(prev => {
      const base = prev?.session === session ? prev : { items: [], extras: [] }
      return { session, items: base.items, extras: base.extras, syncing: true, error: '' }
    })
    const extrasCount = await syncExtras(session)
    if (session.aborted) return
    const extrasErr = extrasErrorRef.current
    const failedExtras = extrasFailedRef.current
    if (!account?.connected) {
      // No Taobao account: keep the secondary platforms' extras we just fetched.
      setRemote(prev => ({
        session,
        items: [],
        extras: prev?.session === session ? prev.extras : [],
        syncing: false,
        error: extrasErr,
      }))
      return { count: extrasCount, extrasCount, failedPlatforms: failedExtras }
    }
    try {
      const { items } = await api<{ items: ParcelItem[] }>('/api/pickup/taobao/packages', undefined, session)
      if (session.aborted) return
      if (!Array.isArray(items)) throw new Error('未收到有效的包裹列表')
      setRemote(prev => ({ session, items, extras: prev?.session === session ? prev.extras : [], syncing: false, error: extrasErr }))
      void backfill(items)
      return { count: items.length, extrasCount, failedPlatforms: failedExtras }
    } catch (err) {
      if (session.aborted) return
      const error = err instanceof Error ? err.message : '同步包裹失败'
      setRemote(prev => prev?.session === session ? { ...prev, syncing: false, error } : prev)
    }
    return undefined
  }

  // Wait for the confirmed account, including a session restored by bootstrap.
  useEffect(() => { if (account?.connected) void sync() }, [session])

  const parcels = useMemo(() => {
    const localOvr: ParcelItem[] = local
    const baseItems = current?.items ?? []
    const extras = current?.extras ?? []
    const remoteVisible = [...baseItems, ...extras]
    // Hide local SMS duplicates when the remote copy is closed/picked (including via
    // overrides or deletion) or already pending with a usable code.
    const remoteWithOvr = applyPickupOverrides(remoteVisible, overrides)
    const closedOrPickedWaybills = new Set(
      remoteWithOvr
        .filter(p => p.status === '已签收' || hasUsableCode(p))
        // Remote copies closed ONLY by a local pick override suppress local items via the
        // pick-timestamp comparison below, so newer SMS arrivals are not swallowed.
        .filter(p => {
          const pk = parcelKey(p)
          return !(pk && overrides.picked[pk] && !overrides.deleted[pk])
        })
        .map(waybill).filter(Boolean),
    )
    const mergedLocal = localOvr.filter(item => {
      const k = parcelKey(item)
      if (k && overrides.deleted[k]) return false
      if (k && overrides.picked[k] && !(item.receivedAt > overrides.picked[k])) return false
      const no = waybill(item)
      return !no || !closedOrPickedWaybills.has(no)
    })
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

  // Upsert a searched/fetched parcel into its source's bucket without clobbering
  // an existing usable pickup code with an empty one, and without deleting cross-platform extras.
  const upsertOne = (list: ParcelItem[], item: ParcelItem, sameSourceOnly: boolean): ParcelItem[] => {
    const no = waybill(item)
    const matches = (p: ParcelItem) => {
      if (sameSourceOnly && (p.source || 'taobao') !== (item.source || 'taobao')) return false
      return no ? waybill(p) === no : Boolean(item.id && p.id === item.id)
    }
    const existing = list.filter(matches)
    const code = hasUsableCode(item)
      ? item.code
      : (existing.find(p => hasUsableCode(p))?.code || item.code || existing.find(p => p.code)?.code || '')
    const merged: ParcelItem = { ...existing[0], ...item, code }
    return [merged, ...list.filter(p => !matches(p))]
  }

  return {
    session, parcels, sync, syncing: Boolean(current?.syncing), error: current?.error || extrasError,
    upsert: (item: ParcelItem) => {
      if (item.source === 'pdd' || item.source === 'sf') {
        setRemote(prev => prev ? { ...prev, extras: upsertOne(prev.extras, item, true) } : prev)
      } else {
        setRemote(prev => prev ? { ...prev, items: upsertOne(prev.items, item, false) } : prev)
      }
    },
    update,
    syncExtras,
    overrides,
    applyLocalAction: (item: ParcelItem, action: 'pick' | 'restore' | 'delete' | 'undelete' | 'reset') => {
      const keys = JSON.parse(bucketKeysKey) as string[]
      const maps = keys.map(k => updatePickupOverride(item, action, k))
      setOverrides(mergeOverrideMaps(maps))
    },
  }
}
