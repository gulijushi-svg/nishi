import type { ComponentChildren, CSSProperties } from 'preact'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { Check, X } from 'lucide-preact'

export function BottomSheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ComponentChildren
}) {
  const [dragY, setDragY] = useState(0)
  const [closing, setClosing] = useState(false)
  const [origin, setOrigin] = useState({ x: 0, y: 40, scale: 1 })
  const startY = useRef<number | null>(null)
  const closeTimer = useRef<number | null>(null)

  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose

  const requestClose = () => {
    if (closing) return
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      close.current()
      return
    }
    setDragY(0)
    setClosing(true)
    // 正常情况由 sheet-panel transform transitionend 收尾；4s 兜底仅在 transitionend 未触发时生效
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null
      close.current()
    }, 4000)
  }
  const requestCloseRef = useRef(requestClose)
  requestCloseRef.current = requestClose

  useLayoutEffect(() => {
    setClosing(false)
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }, [open, title])

  useLayoutEffect(() => () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current)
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
    const dy = (e.touches[0]?.clientY ?? 0) - startY.current
    setDragY(Math.max(0, dy))
  }
  const onTouchEnd = () => {
    if (dragY > 90) requestClose()
    else setDragY(0)
    startY.current = null
  }

  return createPortal(
    <div
      class={`sheet-backdrop ${closing ? 'is-closing' : ''}`}
      style={closing ? { pointerEvents: 'none' } : undefined}
      onClick={e => { if (e.target === e.currentTarget) requestClose() }}
    >
      <div
        ref={panel}
        tabIndex={-1}
        class={`sheet-panel ${closing ? 'is-closing' : ''}`}
        onTransitionEnd={e => {
          if (closing && e.target === panel.current && e.propertyName === 'transform') {
            if (closeTimer.current !== null) {
              window.clearTimeout(closeTimer.current)
              closeTimer.current = null
            }
            close.current()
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
          <button type="button" class="icon-circle" onClick={requestClose} aria-label="关闭">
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
