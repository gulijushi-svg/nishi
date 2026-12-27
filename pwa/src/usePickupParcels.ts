import { useEffect, useLayoutEffect, useMemo, useState } from 'preact/hooks'
import { api } from './api'
import type { AccountsSummary, ParcelItem } from './types'

type RemoteState = {
  session: AbortSignal
  items: ParcelItem[]
  syncing: boolean
  error: string
}

function waybill(p: ParcelItem) {
  return p.trackingNo?.trim().toUpperCase()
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
  useLayoutEffect(() => {
    setRemote(null)
    return () => controller.abort()
  }, [controller])

  const sync = async () => {
    if (!account?.connected || session.aborted || current?.syncing) return
    setRemote({ session, items: current?.items ?? [], syncing: true, error: '' })
    try {
      const { items } = await api<{ items: ParcelItem[] }>('/api/pickup/taobao/packages', undefined, session)
      if (session.aborted) return
      if (!Array.isArray(items)) throw new Error('未收到有效的包裹列表')
      setRemote({ session, items, syncing: false, error: '' })
      return items.length
    } catch (err) {
      if (session.aborted) return
      const error = err instanceof Error ? err.message : '同步包裹失败'
      setRemote(prev => prev?.session === session ? { ...prev, syncing: false, error } : prev)
    }
  }

  // Wait for the confirmed account, including a session restored by bootstrap.
  useEffect(() => { void sync() }, [session])

  const parcels = useMemo(() => {
    if (!current?.items.length) return local
    const numbers = new Set(current.items.map(waybill).filter(Boolean))
    // A matching handwritten record is hidden only while its synced copy is visible.
    return [...current.items, ...local.filter(item => !numbers.has(waybill(item)))]
  }, [current?.items, local])

  const update = (change: (items: ParcelItem[]) => ParcelItem[]) => {
    if (session.aborted) return
    setRemote(prev => prev?.session === session ? { ...prev, items: change(prev.items) } : prev)
  }

  return {
    session, parcels, sync, syncing: Boolean(current?.syncing), error: current?.error,
    upsert: (item: ParcelItem) => update(items => [item, ...items.filter(p => waybill(p) !== waybill(item))]),
    update,
  }
}
