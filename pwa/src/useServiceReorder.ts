import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import {
  HOME_SERVICE_ORDER_KEY,
  findSlotAtPoint,
  isDefaultServiceOrder,
  moveService,
  normalizeServiceOrder,
  readServiceOrder,
  writeServiceOrder,
  type HomeServiceId,
} from './homeServices'

type SlotRect = { left: number; top: number; width: number; height: number }

type PointerSession = {
  pointerId: number
  pointerType: string
  id: HomeServiceId
  tileEl: HTMLElement
  startX: number
  startY: number
  w: number
  h: number
  started: boolean
  released: boolean
  ghost: HTMLElement | null
  visibleIds: HomeServiceId[]
  slots: SlotRect[]
  scrollStartX: number
  scrollStartY: number
  slotIndex: number
  initialOrder: HomeServiceId[]
  hasMoved: boolean
  timer: ReturnType<typeof setTimeout> | null
}

type Options = {
  onAnnounce?: (text: string) => void
}

const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)'

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

/** 判断磁贴在当前布局下是否真实可见（排除 display:none 与被折叠 .fold-inner 裁切的项） */
function isTileVisible(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect()
  if (r.width <= 0 || r.height <= 0) return false
  if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ visibilityProperty: true })) return false
  const foldInner = el.closest<HTMLElement>('.fold-inner')
  if (foldInner) {
    const style = window.getComputedStyle(foldInner)
    if (style.display !== 'contents') {
      const inner = foldInner.getBoundingClientRect()
      const centerY = r.top + r.height / 2
      if (centerY < inner.top || centerY > inner.bottom) return false
    }
  }
  return true
}

export function useServiceReorder(options: Options = {}) {
  const [order, setOrder] = useState<HomeServiceId[]>(() => readServiceOrder())
  // 镜像最新 order 供全局 pointerup 闭包读取
  const orderRef = useRef(order)
  orderRef.current = order
  const [dragId, setDragId] = useState<HomeServiceId | null>(null)
  const [kbdGrabId, setKbdGrabIdState] = useState<HomeServiceId | null>(null)
  const kbdGrabRef = useRef<HomeServiceId | null>(null)
  const setKbdGrabId = useCallback((next: HomeServiceId | null) => {
    kbdGrabRef.current = next
    setKbdGrabIdState(next)
  }, [])
  const [announcement, setAnnouncement] = useState('')
  const boardRef = useRef<HTMLDivElement | null>(null)
  const sessionRef = useRef<PointerSession | null>(null)
  const prevRectsRef = useRef<Map<string, SlotRect>>(new Map())
  const flipEnabledRef = useRef(false)
  const kbdSnapshotRef = useRef<HomeServiceId[] | null>(null)
  const suppressClickRef = useRef<{ id: HomeServiceId; until: number } | null>(null)
  const optionsRef = useRef(options)
  optionsRef.current = options

  const announce = useCallback((text: string) => {
    setAnnouncement(text)
    optionsRef.current.onAnnounce?.(text)
  }, [])

  const commitOrder = useCallback((next: HomeServiceId[], persist = true) => {
    const normalized = normalizeServiceOrder(next)
    flipEnabledRef.current = true
    setOrder(normalized)
    if (persist) writeServiceOrder(normalized)
  }, [])

  // 跨标签页同步顺序
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== HOME_SERVICE_ORDER_KEY && e.key !== null) return
      const updated = readServiceOrder()
      if (sessionRef.current) sessionRef.current.initialOrder = updated
      flipEnabledRef.current = true
      setOrder(updated)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const measureVisibleTiles = useCallback((): { ids: HomeServiceId[]; rects: SlotRect[] } => {
    const board = boardRef.current
    if (!board) return { ids: [], rects: [] }
    const ids: HomeServiceId[] = []
    const rects: SlotRect[] = []
    for (const el of Array.from(board.querySelectorAll<HTMLElement>('.util-cap'))) {
      if (!isTileVisible(el)) continue
      const id = el.dataset.serviceId as HomeServiceId | undefined
      if (!id) continue
      const r = el.getBoundingClientRect()
      ids.push(id)
      rects.push({ left: r.left, top: r.top, width: r.width, height: r.height })
    }
    return { ids, rects }
  }, [])

  // 布局槽位坐标：使用 offsetLeft/offsetTop（纯布局值，不受 FLIP 动画 transform 干扰）
  const measureLayoutSlots = useCallback((): { ids: HomeServiceId[]; rects: SlotRect[] } => {
    const board = boardRef.current
    if (!board) return { ids: [], rects: [] }
    const boardRect = board.getBoundingClientRect()
    const ids: HomeServiceId[] = []
    const rects: SlotRect[] = []
    for (const el of Array.from(board.querySelectorAll<HTMLElement>('.util-cap'))) {
      if (!isTileVisible(el)) continue
      const id = el.dataset.serviceId as HomeServiceId | undefined
      if (!id) continue
      ids.push(id)
      rects.push({
        left: boardRect.left + board.clientLeft + el.offsetLeft,
        top: boardRect.top + board.clientTop + el.offsetTop,
        width: el.offsetWidth,
        height: el.offsetHeight,
      })
    }
    return { ids, rects }
  }, [])

  // 顺序变化后的 FLIP 位移过渡（只作用于真正可见磁贴）
  useLayoutEffect(() => {
    const board = boardRef.current
    if (!board) return
    const nextRects = new Map<string, SlotRect>()
    const canAnimate = flipEnabledRef.current && !prefersReducedMotion()
    flipEnabledRef.current = false

    for (const el of Array.from(board.querySelectorAll<HTMLElement>('.util-cap'))) {
      const id = el.dataset.serviceId
      if (!id || !isTileVisible(el)) continue
      const r = el.getBoundingClientRect()
      const cur = { left: r.left, top: r.top, width: r.width, height: r.height }
      nextRects.set(id, cur)
      const prev = prevRectsRef.current.get(id)
      if (canAnimate && prev && typeof el.animate === 'function') {
        const dx = prev.left - r.left
        const dy = prev.top - r.top
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          el.animate(
            [{ transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)` }, { transform: 'translate3d(0, 0, 0)' }],
            { duration: 250, easing: EASE_OUT },
          )
        }
      }
    }
    prevRectsRef.current = nextRects

    // 键盘抓取期间 DOM 重排可能触发浏览器 blur，确保焦点稳回被抓取的磁贴
    const grabbed = kbdGrabRef.current
    if (grabbed) {
      const target = board.querySelector<HTMLElement>(`.util-cap[data-service-id="${grabbed}"]`)
      if (target && document.activeElement !== target) {
        try { target.focus({ preventScroll: true }) } catch { target.focus() }
      }
    }
  }, [order])

  const teardownSession = useCallback((s: PointerSession) => {
    if (s.timer !== null) clearTimeout(s.timer)
    s.timer = null
    s.ghost?.remove()
    s.ghost = null
    s.tileEl.classList.remove('is-drag-source')
    document.body.classList.remove('is-service-dragging')
    if (sessionRef.current === s) sessionRef.current = null
  }, [])

  // 幽灵节点相对初始位置平移：dx = 当前指针 - 起始指针 + 页面滚动补偿
  const positionGhost = useCallback((s: PointerSession, clientX: number, clientY: number, scale = 1.06) => {
    if (!s.ghost) return
    const dx = clientX - s.startX
    const dy = clientY - s.startY
    s.ghost.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${scale})`
  }, [])

  const activatePointerDrag = useCallback((s: PointerSession) => {
    if (sessionRef.current !== s || s.started) return
    s.started = true
    const measured = measureLayoutSlots()
    s.visibleIds = measured.ids
    s.slots = measured.rects
    s.slotIndex = Math.max(0, s.visibleIds.indexOf(s.id))
    s.scrollStartX = window.scrollX
    s.scrollStartY = window.scrollY

    const origin = s.slots[s.slotIndex]
    if (origin) {
      const ghost = s.tileEl.cloneNode(true) as HTMLElement
      ghost.classList.remove('is-drag-source')
      ghost.classList.add('util-drag-ghost')
      ghost.setAttribute('aria-hidden', 'true')
      ghost.tabIndex = -1
      Object.assign(ghost.style, {
        position: 'fixed',
        left: `${origin.left}px`,
        top: `${origin.top}px`,
        width: `${origin.width}px`,
        height: `${origin.height}px`,
        margin: '0',
        zIndex: '1200',
        pointerEvents: 'none',
      })
      document.body.appendChild(ghost)
      s.ghost = ghost
      positionGhost(s, s.startX, s.startY, prefersReducedMotion() ? 1 : 1.06)
    }
    s.tileEl.classList.add('is-drag-source')
    document.body.classList.add('is-service-dragging')
    setDragId(s.id)
    try { navigator.vibrate?.(8) } catch { /* ignore */ }
    announce(`已抓起${s.tileEl.querySelector('.util-cap-name')?.textContent || '服务'}，拖到目标位置松手`)
  }, [announce, measureLayoutSlots, positionGhost])

  const cancelPointerSession = useCallback((s: PointerSession) => {
    // During a drag the order is only a preview. A cancelled gesture must
    // not leave a different set of shortcuts on screen until the next reload.
    if (s.started && !s.released) {
      orderRef.current = s.initialOrder
      commitOrder(s.initialOrder, false)
      announce('已取消服务排序')
    }
    teardownSession(s)
    setDragId(null)
  }, [announce, commitOrder, teardownSession])

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const s = sessionRef.current
      if (!s || s.released || e.pointerId !== s.pointerId) return
      if (!s.started) {
        const dist = Math.hypot(e.clientX - s.startX, e.clientY - s.startY)
        if (dist <= 8) return
        if (s.pointerType === 'mouse') activatePointerDrag(s)
        else {
          cancelPointerSession(s)
          return
        }
        if (!s.started) return
      }
      e.preventDefault()
      s.hasMoved = true
      positionGhost(s, e.clientX, e.clientY, prefersReducedMotion() ? 1 : 1.06)

      // 用纯布局槽位（不受 FLIP transform 影响）做命中检测；棋盘顶部随页面滚动偏移
      const boardRect = boardRef.current?.getBoundingClientRect()
      const firstSlot = s.slots[0]
      const boardDeltaY = boardRect && firstSlot ? boardRect.top - firstSlot.top : 0
      const slots: SlotRect[] = s.slots.map(r => ({ ...r, top: r.top + boardDeltaY }))
      if (firstSlot) s.slots = slots.map(r => ({ ...r, top: r.top - boardDeltaY }))
      const hit = findSlotAtPoint(e.clientX, e.clientY, slots)
      if (hit >= 0) {
        // 槽位几何固定不动，但槽位上的服务 ID 已随实时换位改变：必须按最新 order 取该可见槽位对应的服务
        const currentOrder = orderRef.current
        const visibleSet = new Set(s.visibleIds)
        const currentVisibleIds = currentOrder.filter(cid => visibleSet.has(cid))
        const targetId = currentVisibleIds[hit]
        if (targetId && currentVisibleIds.indexOf(s.id) !== hit) {
          s.slotIndex = hit
          const targetOrderIdx = currentOrder.indexOf(targetId)
          const nextOrder = moveService(currentOrder, s.id, targetOrderIdx)
          orderRef.current = nextOrder
          flipEnabledRef.current = true
          setOrder(nextOrder)
        }
      }
    }

    const finishPointer = (e: PointerEvent, cancelled: boolean) => {
      const s = sessionRef.current
      if (!s || s.released || e.pointerId !== s.pointerId) return
      if (cancelled || !s.started) return cancelPointerSession(s)

      // Commit once on release. Movement or a blur during the landing
      // animation must not undo a drop that has already been saved.
      s.released = true
      const measured = measureLayoutSlots()
      const landingRect = measured.rects[measured.ids.indexOf(s.id)]
      const changedOrder = orderRef.current.some((v, i) => v !== s.initialOrder[i])
      if (changedOrder) writeServiceOrder(orderRef.current)

      // 原地长按松手仍正常打开服务，拖动后的合成点击不应打开服务。
      if (s.hasMoved || changedOrder) {
        suppressClickRef.current = { id: s.id, until: performance.now() + 260 }
        const blockClick = (ce: MouseEvent) => {
          if (!(ce.target instanceof Element) || !ce.target.closest('.util-cap')) return
          ce.preventDefault()
          ce.stopPropagation()
          window.removeEventListener('click', blockClick, true)
        }
        window.addEventListener('click', blockClick, true)
        setTimeout(() => window.removeEventListener('click', blockClick, true), 260)
      }

      const finish = () => {
        teardownSession(s)
        setDragId(null)
      }

      const reduced = prefersReducedMotion()
      if (s.ghost && landingRect && !reduced && typeof s.ghost.animate === 'function') {
        const ghostLeft = parseFloat(s.ghost.style.left)
        const ghostTop = parseFloat(s.ghost.style.top)
        const endDx = landingRect.left - ghostLeft
        const endDy = landingRect.top - ghostTop
        const startTransform = s.ghost.style.transform
        let done = false
        const once = () => { if (!done) { done = true; finish() } }
        const anim = s.ghost.animate(
          [
            { transform: startTransform, offset: 0 },
            { transform: `translate3d(${endDx.toFixed(1)}px, ${endDy.toFixed(1)}px, 0) scale(1)`, offset: 1 },
          ],
          { duration: 180, easing: EASE_OUT, fill: 'forwards' },
        )
        anim.onfinish = once
        setTimeout(once, 240)
      } else {
        finish()
      }
      announce(changedOrder ? '已调整服务顺序' : '服务顺序未变')
    }

    const onPointerUp = (e: PointerEvent) => finishPointer(e, false)
    const onPointerCancel = (e: PointerEvent) => finishPointer(e, true)
    const onWindowBlur = () => {
      if (sessionRef.current) cancelPointerSession(sessionRef.current)
    }
    const onContextMenu = (e: MouseEvent) => {
      if (sessionRef.current?.started) e.preventDefault()
    }
    const onTouchMove = (e: TouchEvent) => {
      if (sessionRef.current?.started && sessionRef.current.pointerType === 'touch') {
        e.preventDefault()
      }
    }

    window.addEventListener('pointermove', onPointerMove, { passive: false })
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
    window.addEventListener('blur', onWindowBlur)
    window.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      window.removeEventListener('blur', onWindowBlur)
      window.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('touchmove', onTouchMove)
      if (sessionRef.current) teardownSession(sessionRef.current)
    }
  }, [activatePointerDrag, cancelPointerSession, measureLayoutSlots, positionGhost, teardownSession, announce])

  const onTilePointerDown = useCallback((id: HomeServiceId, e: PointerEvent) => {
    if (e.button !== 0 || e.isPrimary === false) return
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    if (sessionRef.current) return
    const tileEl = (e.currentTarget as HTMLElement).closest('.util-cap') as HTMLElement | null
    if (!tileEl || !isTileVisible(tileEl)) return
    const r = tileEl.getBoundingClientRect()
    const s: PointerSession = {
      pointerId: e.pointerId,
      pointerType: e.pointerType || 'mouse',
      id,
      tileEl,
      startX: e.clientX,
      startY: e.clientY,
      w: r.width,
      h: r.height,
      started: false,
      released: false,
      ghost: null,
      visibleIds: [],
      slots: [],
      scrollStartX: window.scrollX,
      scrollStartY: window.scrollY,
      slotIndex: 0,
      initialOrder: [...orderRef.current],
      hasMoved: false,
      timer: null,
    }
    sessionRef.current = s
    if (s.pointerType !== 'mouse') {
      s.timer = setTimeout(() => activatePointerDrag(s), 280)
    }
  }, [activatePointerDrag])

  const onTileClickCapture = useCallback((id: HomeServiceId, e: MouseEvent) => {
    const sup = suppressClickRef.current
    if (sup && sup.id === id && performance.now() < sup.until) {
      e.preventDefault()
      e.stopPropagation()
    }
  }, [])

  const columnCount = useCallback((): number => {
    const board = boardRef.current
    if (!board) return 4
    const cols = window.getComputedStyle(board).gridTemplateColumns.split(/\s+/).filter(Boolean).length
    return cols >= 1 ? cols : 4
  }, [])

  const dropKeyboardGrab = useCallback((id: HomeServiceId, name: string) => {
    setKbdGrabId(null)
    kbdSnapshotRef.current = null
    writeServiceOrder(orderRef.current)
    announce(`已放下${name}，当前排在第 ${orderRef.current.indexOf(id) + 1} 位`)
  }, [announce])

  const onTileKeyDown = useCallback((id: HomeServiceId, name: string, e: KeyboardEvent) => {
    if (sessionRef.current?.started) return
    const grabId = kbdGrabRef.current
    if (e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault()
      if (grabId !== id) {
        kbdSnapshotRef.current = [...orderRef.current]
        setKbdGrabId(id)
        announce(`已抓取${name}，使用方向键移动，空格放下，Esc 取消`)
      } else {
        dropKeyboardGrab(id, name)
      }
      return
    }
    if (grabId !== id) return

    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (kbdSnapshotRef.current) commitOrder(kbdSnapshotRef.current, false)
      setKbdGrabId(null)
      kbdSnapshotRef.current = null
      announce(`已取消移动${name}`)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      dropKeyboardGrab(id, name)
      return
    }

    const cols = columnCount()
    let delta = 0
    if (e.key === 'ArrowLeft') delta = -1
    else if (e.key === 'ArrowRight') delta = 1
    else if (e.key === 'ArrowUp') delta = -cols
    else if (e.key === 'ArrowDown') delta = cols
    else return

    e.preventDefault()
    e.stopPropagation()

    // 根据当前顺序与列数计算目标可见索引（不依赖异步 DOM 重排，连续按键也准确）
    const currentOrder = orderRef.current
    const fromOrder = currentOrder.indexOf(id)
    if (fromOrder < 0) return
    const visibleIds = measureVisibleTiles().ids
    const visibleIndices = currentOrder.map((cid, idx) => ({ cid, idx })).filter(x => visibleIds.includes(x.cid)).map(x => x.idx)
    const posInVisible = visibleIndices.indexOf(fromOrder)
    if (posInVisible < 0) return
    const targetPos = Math.max(0, Math.min(visibleIndices.length - 1, posInVisible + delta))
    if (targetPos === posInVisible) return
    const targetOrderIdx = visibleIndices[targetPos]
    const nextOrder = moveService(currentOrder, id, targetOrderIdx)
    orderRef.current = nextOrder
    commitOrder(nextOrder, true)
    announce(`${name}当前排在第 ${nextOrder.indexOf(id) + 1} 位`)
  }, [announce, columnCount, commitOrder, dropKeyboardGrab, measureVisibleTiles, setKbdGrabId])

  const resetOrder = useCallback(() => {
    const defaults = readServiceOrder({ getItem: () => null })
    commitOrder(defaults, true)
    announce('已恢复默认服务顺序')
  }, [announce, commitOrder])

  useEffect(() => {
    if (!kbdGrabId) return
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (kbdSnapshotRef.current) commitOrder(kbdSnapshotRef.current, false)
        setKbdGrabId(null)
        kbdSnapshotRef.current = null
        announce('已取消移动服务')
      }
    }
    window.addEventListener('keydown', onWindowKeyDown)
    return () => window.removeEventListener('keydown', onWindowKeyDown)
  }, [announce, commitOrder, kbdGrabId])

  const onTileBlur = useCallback((id: HomeServiceId, e: FocusEvent) => {
    if (kbdGrabRef.current !== id) return
    const next = e.relatedTarget as HTMLElement | null
    // DOM 重排导致的瞬时失焦 relatedTarget 为 null：交给 order 变化后的焦点恢复处理
    if (!next) return
    if (next.closest?.('.util-cap')?.getAttribute('data-service-id') === id) return
    setKbdGrabId(null)
    kbdSnapshotRef.current = null
    writeServiceOrder(orderRef.current)
  }, [setKbdGrabId])

  return {
    boardRef,
    order,
    isDefault: isDefaultServiceOrder(order),
    dragId,
    kbdGrabId,
    announcement,
    resetOrder,
    onTilePointerDown,
    onTileClickCapture,
    onTileKeyDown,
    onTileBlur,
  }
}
