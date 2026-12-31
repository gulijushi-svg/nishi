import type { ComponentChildren, CSSProperties } from 'preact'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { Check, X } from 'lucide-preact'

export function BottomSheet({
  open,
  title,
  onClose,
  closeDisabled = false,
  children,
}: {
  open: boolean
  title: string
  onClose: () => void
  closeDisabled?: boolean
  children: ComponentChildren
}) {
  const [dragY, setDragY] = useState(0)
  const [closing, setClosing] = useState(false)
  const [origin, setOrigin] = useState({ x: 0, y: 40, scale: 1 })
  const startY = useRef<number | null>(null)
  const closeTimer = useRef<number | null>(null)
  const verifyTimer = useRef<number | null>(null)

  const panel = useRef<HTMLDivElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  const closeDisabledRef = useRef(closeDisabled)
  closeDisabledRef.current = closeDisabled
  const openRef = useRef(open)
  openRef.current = open
  const closingRef = useRef(false)
  closingRef.current = closing

  const clearCloseTimers = () => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
    if (verifyTimer.current !== null) {
      window.clearTimeout(verifyTimer.current)
      verifyTimer.current = null
    }
  }

  const rollbackClose = () => {
    clearCloseTimers()
    closingRef.current = false
    setClosing(false)
    setDragY(0)
    if (backdrop.current) backdrop.current.style.pointerEvents = ''
    if (panel.current) {
      panel.current.style.pointerEvents = ''
      panel.current.style.transform = ''
      panel.current.removeAttribute('aria-hidden')
    }
  }

  const finishClose = () => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
    if (!openRef.current) {
      rollbackClose()
      return
    }
    close.current()
    // 父组件若因忙碌等原因拒绝关闭（open 仍为 true），异步校验后回滚 closing 态，避免弹层永久锁死。
    if (verifyTimer.current !== null) window.clearTimeout(verifyTimer.current)
    verifyTimer.current = window.setTimeout(() => {
      verifyTimer.current = null
      if (openRef.current && closingRef.current) {
        rollbackClose()
      }
    }, 0)
  }

  const requestClose = () => {
    if (closingRef.current || closeDisabledRef.current) return
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      close.current()
      return
    }
    setDragY(0)
    closingRef.current = true
    setClosing(true)
    // 正常情况由 sheet-panel transform transitionend 收尾；4s 兜底仅在 transitionend 未触发时生效
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null
      finishClose()
    }, 4000)
  }
  const requestCloseRef = useRef(requestClose)
  requestCloseRef.current = requestClose

  useLayoutEffect(() => {
    closingRef.current = false
    setClosing(false)
    clearCloseTimers()
  }, [open, title])

  useLayoutEffect(() => {
    if (!closeDisabled) return
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
    if (verifyTimer.current !== null) {
      window.clearTimeout(verifyTimer.current)
      verifyTimer.current = null
    }
    if (closingRef.current || startY.current !== null) {
      closingRef.current = false
      setClosing(false)
      setDragY(0)
      startY.current = null
    }
  }, [closeDisabled])

  useLayoutEffect(() => () => {
    clearCloseTimers()
  }, [])

  useLayoutEffect(() => {
    if (!open || !panel.current) return
    const root = panel.current
    const previousFocus = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        requestCloseRef.current()
      }
      if (e.key !== 'Tab') return
      const focusable = [...root.querySelectorAll<HTMLElement>(
        'button, a[href], input, select, textarea, [tabindex]'
      )].filter(el => !el.matches(':disabled') && el.tabIndex >= 0 && el.getClientRects().length)
      const first = focusable[0]
      const last = focusable.at(-1)
      if (!first || !last) return
      if (e.shiftKey && (document.activeElement === first || document.activeElement === root)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
      previousFocus?.focus({ preventScroll: true })
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open || !panel.current) return
    const active = document.activeElement as HTMLElement | null
    if (active && active !== document.body && !panel.current.contains(active)) {
      const r = active.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) {
        if (window.innerWidth >= 720) {
          const dx = Math.max(-36, Math.min(36, (r.left + r.width / 2 - window.innerWidth / 2) * 0.14))
          const dy = Math.max(-24, Math.min(32, (r.top + r.height / 2 - window.innerHeight / 2) * 0.14))
          setOrigin({ x: Number(dx.toFixed(1)), y: Number(dy.toFixed(1)), scale: 0.97 })
        } else {
          setOrigin({ x: 0, y: 40, scale: 1 })
        }
      }
    } else {
      setOrigin({ x: 0, y: window.innerWidth >= 720 ? 20 : 40, scale: window.innerWidth >= 720 ? 0.98 : 1 })
    }
    setDragY(0)
    panel.current.querySelector('.sheet-body')?.scrollTo(0, 0)
    panel.current.focus({ preventScroll: true })
  }, [open, title])

  if (!open) return null

  const onTouchStart = (e: TouchEvent) => {
    startY.current = e.touches[0]?.clientY ?? null
  }
  const onTouchMove = (e: TouchEvent) => {
    if (startY.current === null) return
    if (closeDisabledRef.current) {
      setDragY(0)
      return
    }
    const dy = (e.touches[0]?.clientY ?? 0) - startY.current
    setDragY(Math.max(0, dy))
  }
  const onTouchEnd = () => {
    const shouldClose = dragY > 90
    setDragY(0)
    if (shouldClose) requestClose()
    startY.current = null
  }

  return createPortal(
    <div
      ref={backdrop}
      class={`sheet-backdrop ${closing ? 'is-closing' : ''}`}
      style={closing ? { pointerEvents: 'none' } : undefined}
      onClick={e => { if (e.target === e.currentTarget) requestClose() }}
    >
      <div
        ref={panel}
        tabIndex={-1}
        class={`sheet-panel ${closing ? 'is-closing' : ''}`}
        onTransitionEnd={e => {
          if (closingRef.current && e.target === panel.current && e.propertyName === 'transform') {
            finishClose()
          }
        }}
        style={{
          '--from-x': `${origin.x}px`,
          '--from-y': `${origin.y}px`,
          '--from-scale': String(origin.scale),
          ...(dragY > 0 ? { transform: `translateY(${dragY}px)`, transition: 'none' } : {}),
        } as CSSProperties}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-hidden={closing || undefined}
      >
        <div
          class="sheet-handle-area"
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onTouchCancel={() => { setDragY(0); startY.current = null }}
        >
          <div class="sheet-handle" />
        </div>
        <div class="sheet-head">
          <h2>{title}</h2>
          <button type="button" class="icon-circle" onClick={requestClose} aria-label="关闭" disabled={closeDisabled}>
            <X size={17} />
          </button>
        </div>
        <div class="sheet-body">{children}</div>
      </div>
    </div>,
    document.body
  )
}

export function SuccessContent({
  title,
  subtitle,
  onDone,
}: {
  title: string
  subtitle: string
  onDone: () => void
}) {
  return (
    <div class="success-view">
      <div class="success-ring"><Check size={32} strokeWidth={2.8} /></div>
      <h3 style={{ margin: '0 0 6px', fontSize: 19 }}>{title}</h3>
      <p style={{ margin: '0 0 22px', color: 'var(--ink-mid)', fontSize: 14 }}>{subtitle}</p>
      <button type="button" class="btn primary full" onClick={onDone}>完成</button>
    </div>
  )
}
