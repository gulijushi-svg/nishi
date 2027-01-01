import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { STORAGE_KEY, emptyState, readStoredState } from '../data.js'
import { mergeStateWrite, sameValue } from '../stateSync.js'
import type { AppState } from './types'

interface Snapshot {
  raw: string | null
  generation: string
  state: AppState
  damaged: boolean
}

function readSnapshot(): Snapshot {
  let raw: string | null = null
  let damaged = false
  try {
    raw = localStorage.getItem(STORAGE_KEY)
    if (raw !== null) {
      const json = JSON.parse(raw)
      const state = readStoredState(json, () => { damaged = true }) as AppState
      const generation = typeof json.generation === 'string' ? json.generation : ''
      return { raw, generation, state, damaged }
    }
  } catch { damaged = true }
  return { raw, generation: '', state: emptyState() as AppState, damaged }
}

type Choice = 'local' | 'remote'

// Each save reads the current disk copy under the same origin lock. Events
// help other open tabs update, but missing one must never lose a later save.
export function useStateSync(invalidate: () => void, editing: boolean) {
  const [initial] = useState(readSnapshot)
  const base = useRef(initial)
  const [state, setState] = useState(initial.state)
  const stateRef = useRef(state)
  const [saveFailed, setSaveFailed] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [writeConflicts, setConflicts] = useState<string[]>([])
  const [protectedCache, setProtected] = useState(initial.damaged)
  const status = useRef({ stopped: false, first: true, editing, reset: false, live: true })
  const pending = useRef<{ raw: string | null; fields: string[] } | null>(null)
  useLayoutEffect(() => {
    stateRef.current = state
    status.current.editing = editing
  }, [state, editing])

  const reconcile = useCallback((choice?: Choice, confirmDamage = false) => {
    const save = () => {
      const current = status.current
      const prior = base.current
      if (!current.live || current.stopped || (prior.damaged && !confirmDamage && !current.reset)) return
      const local = stateRef.current
      const disk = readSnapshot()
      const changed = disk.raw !== prior.raw
      const stop = () => {
        current.stopped = true
        invalidate()
        setBlocked(true)
      }
      // Reset, restore and owner transitions are boundaries, never ordinary
      // field edits. Do not revive an old session even if the key reappears.
      if (changed && (disk.raw === null || disk.generation !== prior.generation ||
          disk.state.teachingAccount !== prior.state.teachingAccount ||
          (prior.state.onboarded && !disk.state.onboarded) || prior.damaged ||
          current.reset || local.teachingAccount !== prior.state.teachingAccount)) return stop()
      if (disk.damaged && !(confirmDamage || current.reset)) {
        invalidate()
        base.current = disk
        pending.current = null
        setConflicts([])
        setProtected(true)
        return
      }
      if (!current.first && !changed && !current.reset && !confirmDamage && sameValue(local, prior.state)) return
      let next = local
      if (changed) {
        const fields = pending.current
        const choices = choice && fields?.raw === disk.raw
          ? Object.fromEntries(fields.fields.map(key => [key, choice])) : {}
        const { merged, conflicts } = mergeStateWrite(prior.state, local, disk.state, choices)
        if (conflicts.length) {
          pending.current = { raw: disk.raw, fields: conflicts }
          setConflicts(conflicts)
          return
        }
        next = merged as AppState
      }
      // A generation lives only in the storage envelope, never in backups.
      const generation = current.reset || confirmDamage || local.teachingAccount !== prior.state.teachingAccount
        ? crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
        : disk.generation
      const raw = changed && disk.raw !== null && sameValue(next, disk.state)
        ? disk.raw : JSON.stringify(generation ? { ...next, generation } : next)
      if (raw !== disk.raw || current.first && !changed) localStorage.setItem(STORAGE_KEY, raw)
      current.first = false
      current.reset = false
      base.current = { raw, state: next, generation, damaged: false }
      pending.current = null
      setConflicts(keys => keys.length ? [] : keys)
      setSaveFailed(false)
      setProtected(false)
      if (!sameValue(next, local)) {
        stateRef.current = next
        setState(next)
      }
    }
    const failed = () => { if (status.current.live) setSaveFailed(true) }
    try {
      if (navigator.locks?.request) void navigator.locks.request(STORAGE_KEY, save).catch(failed)
      else save()
    } catch { failed() }
  }, [invalidate])

  useEffect(() => {
    status.current.live = true
    const refresh = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY && event.key !== null) return
      if (!status.current.editing && !pending.current) reconcile()
    }
    window.addEventListener('storage', refresh)
    return () => {
      status.current.live = false
      window.removeEventListener('storage', refresh)
    }
  }, [reconcile])
  useEffect(() => {
    if (!editing || !sameValue(state, base.current.state)) reconcile()
  }, [state, editing, reconcile])

  return {
    state, stateRef, setState, protectedCache, saveFailed, blocked, writeConflicts,
    saveState: () => reconcile(undefined, protectedCache),
    resolveWriteConflicts: (choice: Choice) => reconcile(choice),
    replaceState: (next: AppState | ((previous: AppState) => AppState)) => {
      status.current.reset = true
      setState(next)
    },
  }
}
