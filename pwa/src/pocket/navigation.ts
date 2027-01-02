import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { activityId, pocketHash, pocketRoute, pocketRouteId, POCKET_PASTE } from './links'

export const screenNames = {
  feed: 'PU 口袋', mine: 'PU 口袋', credits: '学分认定', calendar: '活动日历', tribes: '二课部落', messages: '消息通知',
  my: '我的活动', favorites: '我的收藏', signIn: '待签到', signOut: '待签退', evaluate: '待评价',
}
export type Screen = keyof typeof screenNames
export const panelNames = {
  overview: '活动详情', members: '全部成员', notices: '活动公告', record: '签到记录',
  signIn: '现场签到', signOut: '现场签退', evaluate: '活动评价', cancel: '取消报名',
  cancelApply: '申请取消报名', share: '分享活动',
}
export type Panel = keyof typeof panelNames

function current() {
  const { hash, search } = location
  const id = pocketRouteId(hash) || (!hash ? activityId(new URLSearchParams(search).get('puActivityId')) : null)
  const page = hash.slice('#pocket/'.length)
  const from = history.state?.pocketScreen
  const screen: Screen = hash === '#pocket' ? 'feed' : Object.hasOwn(screenNames, page) ? page
    : Object.hasOwn(screenNames, from) ? from : 'feed'
  const paste = hash === POCKET_PASTE || (pocketRoute(hash) && hash !== '#pocket' && !id && !Object.hasOwn(screenNames, page))
  const panel: Panel = id && Object.hasOwn(panelNames, history.state?.pocketPanel) ? history.state.pocketPanel : 'overview'
  return { screen, id, paste, panel }
}

function screenHash(screen: Screen) {
  return screen === 'feed' ? '#pocket' : '#pocket/' + screen
}

// Keep secondary views in browser history too, so Android Back dismisses a
// member list before closing its activity. Only the public activity id is shared.
export function usePocketNavigation(exit: () => void) {
  const [route, setRoute] = useState(current)
  useEffect(() => {
    const sync = () => setRoute(current())
    window.addEventListener('hashchange', sync)
    window.addEventListener('popstate', sync)
    return () => {
      window.removeEventListener('hashchange', sync)
      window.removeEventListener('popstate', sync)
    }
  }, [])
  function go(hash: string, replace = false, panel: Panel = 'overview') {
    const state = { ...history.state, pocketScreen: route.screen, pocketPanel: panel,
      pocketBack: replace ? !!history.state?.pocketBack : true }
    if (replace) history.replaceState(state, '', hash)
    else history.pushState(state, '', hash)
    setRoute(current())
  }
  function back() {
    if (history.state?.pocketBack) return history.back()
    if (route.id || route.paste) return go(screenHash(route.screen), true)
    if (route.screen !== 'feed' && route.screen !== 'mine') return go('#pocket', true)
    exit()
  }
  function screen(next: Screen) {
    go(screenHash(next), next === 'feed' || next === 'mine')
    window.scrollTo(0, 0)
  }
  function activity(id: number) {
    if (activityId(id)) go(pocketHash(id), route.paste)
  }
  function panel(next: Panel) {
    if (route.id) go(pocketHash(route.id), route.panel !== 'overview', next)
  }
  return { ...route, back, openScreen: screen, openActivity: activity, openPanel: panel, openPaste: () => go(POCKET_PASTE) }
}
export type PocketNavigation = ReturnType<typeof usePocketNavigation>

// Discard slow reads when a search, tab, month or account changes. No page
// is committed until its request succeeds, so a manual retry keeps the cursor.
export type Batch<T> = { items: T[]; more?: boolean; total?: number; partial?: boolean }
export type OnError = (error: unknown, fallback: string) => boolean
export function usePages<T extends { id: number | string }>(
  key: string, enabled: boolean, read: (page: number) => Promise<Batch<T>>,
  onError: OnError, sort?: (a: T, b: T) => number,
) {
  const [batch, setBatch] = useState<Batch<T>>({ items: [] })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const stamp = useRef(0)
  const cursor = useRef(0)
  const activeKey = useRef(key)
  const failedPage = useRef(1)
  const active = useRef(false)
  const loaded = useRef('')
  const load = async (page: number) => {
    if (active.current && page !== 1) return
    const request = ++stamp.current
    active.current = true
    setBusy(true)
    setError('')
    try {
      const next = await read(page)
      if (request !== stamp.current) return
      const items = new Map((page > 1 ? batch.items : []).map(item => [item.id, item]))
      const size = items.size
      for (const item of next.items) items.set(item.id, item)
      const all = Array.from(items.values())
      if (sort) all.sort(sort)
      setBatch({ ...next, items: all, more: next.more && items.size > size })
      cursor.current = page
      loaded.current = key
    } catch (err) {
      if (request !== stamp.current) return
      failedPage.current = page
      if (!onError(err, '加载失败')) setError(err instanceof Error ? err.message : '加载失败')
    } finally {
      if (request === stamp.current) {
        active.current = false
        setBusy(false)
      }
    }
  }
  useLayoutEffect(() => {
    activeKey.current = key
    loaded.current = ''
    cursor.current = 0
    active.current = false
    setBatch({ items: [] })
    setError('')
    setBusy(false)
    return () => { stamp.current++ }
  }, [key])
  useEffect(() => {
    if (enabled && loaded.current !== key && !active.current) void load(1)
  }, [key, enabled])
  return {
    ...(activeKey.current === key ? batch : { items: [] }), busy: busy || activeKey.current !== key,
    error, refresh: () => load(1), moreItems: () => load(error ? failedPage.current : cursor.current + 1),
  }
}
